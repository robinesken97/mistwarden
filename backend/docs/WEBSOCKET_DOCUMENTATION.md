# Mistwarden WebSocket Documentation

**Last Updated:** 2026-10-31

> **This is not a public API.** These events are the ones Mistwarden's own web
> client sends and receives. They are not versioned, carry no compatibility
> promise, and may change shape or disappear in a point release. A program
> *can* use them: signing in with `POST /api/auth/login` returns a session
> cookie that authenticates the Socket.io connection as that user, with that
> user's permissions and no stability promise.

## Table of Contents

1. [Overview](#overview)
2. [Connection Setup](#connection-setup)
3. [Authentication](#authentication)
4. [Event Reference](#event-reference)
5. [Token Movement — a worked example](#token-movement--a-worked-example)
6. [Fog, lighting and explored memory](#fog-lighting-and-explored-memory)
7. [Drawings on the map](#drawings-on-the-map)
8. [Error Handling](#error-handling)
9. [Client Examples](#client-examples)
10. [Testing](#testing)
11. [Event Inventory](#event-inventory)

---

## Overview

Mistwarden uses Socket.io for real-time bidirectional communication between clients and server. WebSocket connections enable features like:

- Real-time token movement
- Dice roll synchronization (public and secret rolls)
- In-game chat, whispers to one member included
- Map switching (the GM's `map.change`)
- Wall segment management (add, remove, bulk operations) and doors
- Light sources, manual fog of war and explored memory
- Map pings
- Drawing on the map, the previews of strokes on their way and the laser pointer
- Spirit layer control and per-token visibility
- Initiative tracker (combat state, turn advancement)
- Announcements of the session lifecycle (`session.started`, `session.paused`, `session.resumed`, `session.ended`)
- Vibe tracker updates
- Atmosphere effects and ambient audio
- Character HP updates

Five things people expect on the socket are not there:

- **Creating, editing and deleting a token** are REST calls (`POST`, `PUT` and
  `DELETE` under `/api/campaigns/{campaignId}/maps/{id}/tokens`). There is no
  token event for them: when the map is the one the campaign is showing, each
  route sends every connected member `map.changed` with the map as they may see
  it (the event `map.change` sends), and the initiative order again while
  something is in it. The map goes up to 100 ms after the change, at most once
  in that time for each map and as it stands then, so a burst of changes
  arrives as one map. A script needs to send nothing more, and a player's edit
  to a token they control reaches the table the same way. Moving a token is the
  one token change with socket events of its own (below).
- **Starting, pausing, resuming and ending a session** are REST calls too
  (`POST /api/campaigns/{campaignId}/sessions`, then `PUT .../sessions/{sessionId}/pause`,
  `PUT /api/campaigns/{campaignId}/resume` and `PUT .../sessions/{sessionId}/end`), and so is
  reopening the last ended one (`POST .../sessions/{sessionId}/reopen`, announced as
  `session.resumed`). The socket only carries the `session.*` announcements the server
  broadcasts when one of them happens; `session.ended` also comes by itself when a forgotten
  session has had no activity for the campaign's `endSessionAfterHours`.
- **Saving the vibe periods** (Time of Day) is a REST call (`PUT /api/campaigns/{campaignId}/vibe`,
  or `vibeSettings` in `PUT /api/campaigns/{campaignId}`, which saves them the same way);
  switching period is `vibe.update`. The save sends every connected member
  `vibe.settings.updated` with `campaignId`, the stored `vibeSettings`,
  `currentVibe`, `updatedBy` and `timestamp`. `currentVibe` is the period in
  force under the spelling it was saved with, or `null` once that period was
  renamed or deleted. Neither a save nor a switch touches what is playing or
  the mood in force; a period's stored `audio` is never played.
- **Saving Campaign Settings** is a REST call (`PUT /api/campaigns/{campaignId}`).
  When the save carries the name, description, game system, chat cooldown,
  **Players may draw**, the table rules or **Players see AC and DC**
  (`playersSeeTargetNumbers`), changed or not, every connected member is sent
  `campaign.settings.updated` with `campaignId`, `name`, `description`,
  `gameSystem`, `chatCooldownEnabled`, `chatCooldownSeconds` and
  `playersMayDraw`, `rules`, `playersSeeTargetNumbers` and the page's other
  settings as stored. A refused save sends nothing.
- **Handing the GM's seat to another member** is a REST call
  (`PUT /api/campaigns/{campaignId}/gm`, also answered at `.../dm`, the path
  versions before 1.7.0 gave it). The campaign is then sent
  `campaign.gm.transferred` with `campaignId`, `previousGmId` and `newGmId`.
  For this release the same payload, which also carries the fields older
  versions read, `previousDmId` and `newDmId`, goes out a second time as
  `campaign.dm.transferred`, the name those versions listen for; it goes in
  the release after.

### Architecture

```
┌─────────────────┐         WebSocket         ┌─────────────────┐
│                 │ ◄─────────────────────────► │                 │
│  Client A (GM)  │         Socket.io          │  Mistwarden Server │
│                 │ ◄─────────────────────────► │                 │
└─────────────────┘                             └─────────────────┘
                                                         ▲
                                                         │
                                                         │
                                                         ▼
                                                ┌─────────────────┐
                                                │  Client B       │
                                                │  (Player)       │
                                                └─────────────────┘
```

### Room Structure

**User Rooms:**
- Each user has a personal room (userId), holding every socket of theirs in every campaign they have open
- The server uses it to reach all of them at once: `invitation.received`, a role change, a removal or a leave, an ended sign-in
- A whisper does not go through it: it goes to the sender's and the recipient's sockets in the campaign it was sent in

**Campaign Rooms:**
- Each campaign has a room (campaignId)
- Members join via `authenticate` event
- One campaign per connection: authenticating a connection into another
  campaign leaves every other campaign room first, and each of those gets
  `user.left` and a fresh `presence.state`. `authenticate` events on one
  connection are handled one at a time, so two sent together end with the
  connection in the last campaign only
- Every broadcast that reads a connection's role skips a connection whose
  campaign is not the room being broadcast to
- Deleting a campaign empties its room: every connection in it gets
  `campaign.access.revoked` with reason `campaign-deleted` ("This campaign was
  deleted.") and forgets the campaign
- Used for broadcasting game events. A map's own events reach only those who
  may read the map: every member for the campaign's current map, the GM's
  sockets for any other (see **A map a player may read is the campaign's
  current one** under Fog, lighting and explored memory)

---

## Connection Setup

### Client-Side Connection

```javascript
import io from 'socket.io-client';

// IMPORTANT: Must be logged in via REST API first
// Session cookie required for authentication

const socket = io('http://localhost:4000', {
  withCredentials: true,  // Send session cookie
  transports: ['websocket', 'polling']
});

// Connection established
socket.on('connect', () => {
  console.log('Connected:', socket.id);
});

// Server acknowledges connection
socket.on('connected', (data) => {
  console.log('User ID:', data.userId);
  console.log('Timestamp:', data.timestamp);
});

// Connection errors
socket.on('connect_error', (error) => {
  console.error('Connection failed:', error.message);
});

// Disconnection
socket.on('disconnect', (reason) => {
  console.log('Disconnected:', reason);
});
```

**The longest message the server reads is 1,000,000 bytes** (Socket.IO's `maxHttpBufferSize`, counted as the client sends the event: its packet types, then the event's name and payload as JSON). A longer one is not read: the connection closes, and the client has to connect and authenticate again. The web client sends a fog box that would be longer in parts (see **Manual fog of war** below).

### Prerequisites

1. **Login via REST API:**
```javascript
const response = await fetch('http://localhost:4000/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include', // Important!
  body: JSON.stringify({
    email: 'you@example.com',
    password: 'your-own-password'
  })
});
```

2. **Obtain session cookie:**
- Cookie name: `cozyvtt.sid`
- Automatically sent with WebSocket handshake if `withCredentials: true`

3. **Connect to WebSocket:**
```javascript
const socket = io('http://localhost:4000', {
  withCredentials: true
});
```

A handshake a browser marks as made from another site (`Sec-Fetch-Site` of
`same-site` or `cross-site`) is refused unless its `Origin` is exactly
`CORS_ORIGIN`, as the HTTP API refuses such a request. A program that is not
a browser sends no such header and connects as above. That refusal is what makes
the client's `connect_error` fire; a connection with no usable sign-in is
accepted and then ended, as the next paragraph says.

The handshake accepts a sign-in with no two-factor step left to finish, made
less than 30 days ago (`REMEMBER_ME_MAX_AGE`, 30 days unless set otherwise),
whose account still exists, has no password change due and is not an
administrator past their 7 days without two-factor authentication. Anything else is refused with
`error { message: 'Unauthorized' }` and disconnected: a session that has passed
the password step but not the code, a sign-in older than 30 days, one whose
account must set a new password, must set up two-factor authentication or no
longer exists, one that has ended, and a
connection with no session cookie at all. The connection itself is accepted
first: the client sees `connect`, then the `error` event, then `disconnect`
with the reason `io server disconnect`. It never sees `connected`. Every
`authenticate` reads the sign-in from the session store again (still there,
past the two-factor step, under 30 days old, and the same user's) and the
account's two-factor deadline, so a sign-in that ends later (signing out,
expiry, a password change elsewhere) cannot join a campaign, nor can an
administrator whose 7 days ran out while the connection was open. A database
error while the deadline is checked lets the connection through, as the HTTP
API lets the request through. An open connection is also checked on a timer:
every minute it is ended once its sign-in is past the 30 days, and every five
minutes once its sign-in has left the session store, or its administrator
has run out of days, each with `campaign.access.revoked` (reason `signed-out`)
and then a disconnect.

While an administrator restores a backup, from the moment the database starts
being replaced until the restore ends, every open connection is sent
`campaign.access.revoked` with reason `signed-out` and the message "The instance is being
restored from a backup. Sign in again once it has finished." and closed, and a new connection is sent `error` with the message "The instance
is being restored from a backup. Try again in a minute; everyone signs in again
once it has finished." and closed. A connection whose handshake was still
under way as the database began to be replaced, and that got in regardless, is
ended the same way once the backup is loaded, with the message "The instance was restored from
a backup. Sign in again." The restored database holds no sign-ins, so a client
signs in again afterwards, and the initiative order kept in memory is cleared.
The HTTP API answers 503 for the same span.

---

## Authentication

### Campaign Authentication

Before sending/receiving game events, authenticate to a campaign. Send
`authenticate` once `connected` has arrived: the server registers a
connection's event handlers only after the handshake's sign-in check, which
reads the database, so an `authenticate` sent on `connect` can reach it first
and is then dropped without an answer. The server sends `connected` on every
new connection, an automatic reconnect included, so that is also where a client
joins again.

```javascript
socket.on('connected', () => {
  socket.emit('authenticate', {
    campaignId: 'campaign-uuid-here'
  });
});

// Success
socket.on('authenticated', (data) => {
  console.log('Authenticated to campaign:', data.campaignId);
  console.log('Your role:', data.role); // GM, PLAYER, or SPECTATOR
});

// Error
socket.on('error', (data) => {
  console.error('Authentication failed:', data.message);
});
```

### Authentication Flow

```
1. Client emits 'authenticate' with campaignId
2. Server validates:
   - `campaignId` is given, as text ("Campaign ID required" otherwise)
   - The sign-in the connection was opened under is still signed in: still
     in the session store, past the two-factor step and under 30 days old
     (checked on every `authenticate`, not only when the connection opened);
     if not, the server answers `error` "Unauthorized" and closes the connection
   - The account is not an administrator past their 7 days without two-factor
     authentication; if it is, the same "Unauthorized" and close
   - The campaign exists and the user is a member of it. If not, the socket
     is sent 'campaign.access.revoked' (reason 'campaign-deleted', or
     'removed' or 'left' within a minute of a removal or a leave, otherwise
     'not-member'), leaves every campaign room it is in and gets no
     'authenticated'
3. In one step after that check, the socket leaves every other campaign room
   it is in, joins the campaign room and takes the campaignId and role
4. Each campaign left gets 'user.left' and a fresh 'presence.state'. A
   removal from the new campaign made meanwhile ends the join here: the
   socket is sent 'campaign.access.revoked' and no 'authenticated'
5. The server reads the membership once more: if it is gone the socket is
   sent 'campaign.access.revoked' (reason 'removed' or 'left', as the removal
   or the leave said, or 'not-member' when the server has no record of which
   from the last minute), leaves the campaign and gets no 'authenticated'; if
   the role changed, the socket takes the new one
6. Server emits 'authenticated' to client, with the role from step 5, so a
   state request sent on hearing it is answered for that role
7. If the socket was already in this campaign with the same role (a re-join),
   the server sends 'presence.state' to that socket alone; nobody else is
   told. Otherwise it broadcasts 'user.joined' to the other campaign members,
   then 'presence.state' to the whole campaign
```

### Permission Checks

All game events require campaign authentication:
- Token movement
- Dice rolls
- Chat messages
- Map changes

Specific events also check role:
- GM can move any token
- Player can only move tokens they control
- Spectator can send chat messages, whispers among them, and map pings but cannot roll dice, roll initiative, move tokens, open or close doors, draw on the map or erase a drawing, or change a character's hit points or hit dice

---

## Event Reference

The connection, authentication and presence events, with their payloads.
For every other event, see the [Event Inventory](#event-inventory).

### Connection Events

#### `connected`
**Direction:** Server → Client
**When:** After successful WebSocket connection, once the sign-in and the per-account connection limit have been checked; on every new connection, a reconnect included. Send `authenticate` after it
**Payload:**
```typescript
{
  userId: string;      // Your user ID
  timestamp: string;   // ISO 8601 timestamp
}
```

#### `disconnect`
**Direction:** Server → Client (automatic)
**When:** Connection lost
**Reason:** String explaining why (e.g., "transport close", "client namespace disconnect")

---

### Authentication Events

#### `authenticate`
**Direction:** Client → Server
**Purpose:** Join a campaign room
**Payload:**
```typescript
{
  campaignId: string;  // UUID of campaign to join
  keepsWalls?: true;   // optional: this page keeps the walls and lights of each map.changed
}
```
With `keepsWalls: true`, `map.changed` leaves out walls and lights this connection already has (see **A map a player may read is the campaign's current one**).

**Response:** `authenticated`, `campaign.access.revoked` or `error`. `error` "Unauthorized", followed by the server closing the connection, means the sign-in this connection was opened under has ended (signed out, expired, older than 30 days, or ended by a password change), or the account is an administrator past their 7 days without two-factor authentication, who must set it up first; sign in again. A campaign that does not exist, or one the user is not a member of, is answered with [`campaign.access.revoked`](#campaignaccessrevoked) (reason `campaign-deleted`; `removed` or `left` within a minute of the user's removal or leave; otherwise `not-member`), and the connection leaves every campaign room it was in. The other refusals are an `error` and leave the connection open: "Campaign ID required", and "Authentication failed" or "Internal server error" for a failure inside the server. A socket that joins the campaign it is already in, with the same role, is answered (`authenticated`, then `presence.state` to it alone) without the table being told again. Joins are under a flood ceiling; see [Flood ceilings](#fog-lighting-and-explored-memory).

#### `authenticated`
**Direction:** Server → Client
**When:** Successfully joined campaign
**Payload:**
```typescript
{
  userId: string;
  campaignId: string;
  role: 'GM' | 'PLAYER' | 'SPECTATOR';
  timestamp: string;
}
```

#### `campaign.access.revoked`
**Direction:** Server → Client
**When:** This connection may no longer use its campaign, or may not join the one it asked for: the GM removed the member, the member left the campaign (`POST /api/campaigns/:campaignId/leave`, every one of their connections to it, the one that asked included), the owner deleted the campaign, or the sign-in the connection was opened under ended (signed out, a password changed or reset, two-factor authentication turned on or off from another device, a platform role changed, the account deleted, or the instance restored from a backup), or an `authenticate` named a campaign that does not exist or one the user is not a member of. A sign-in that reaches its 30 days is told so within a minute ("Your sign-in has reached its 30-day limit. Sign in again.", or at once when a request of that sign-in is refused for it); one that expires, or is removed to keep the account at 20 sign-ins, within five minutes ("Your sign-in has ended. Sign in again."). Either way the server then closes the connection
**Payload:**
```typescript
{
  campaignId: string | null;  // the campaign the connection was in, or the one it asked to join; null if it had not joined one
  reason: 'removed' | 'left' | 'campaign-deleted' | 'signed-out' | 'not-member';
  message: string;            // a sentence for the person, e.g. "You were removed from this campaign."
}
```

What follows depends on the reason:

| `reason` | The connection afterwards | What a client should do |
| --- | --- | --- |
| `removed` | Stays open, but has left the campaign's room and is no longer authenticated to any campaign: it hears nothing from the table, and every campaign event it sends is refused. A connection that asks to join the campaign within a minute of the removal (one that was joining at the time, or reconnects) is answered the same way | Stop, show `message`, leave the campaign |
| `left` | The same as `removed`; `message` is "You left this campaign." The HTTP answer to the leave carries the same sentence, so the tab that asked may show whichever arrives first, once | The same |
| `campaign-deleted` | The same, for every connection that was in the campaign. A join of a campaign that does not exist is answered the same way, with "This campaign does not exist. It may have been deleted." | The same |
| `not-member` | The same, for a join of a campaign the user is not a member of: one they were never in, or one they left or were removed from more than a minute before. The minute is kept in the backend process's memory, so a restart starts it again with no record. `message` is "You are not a member of this campaign." and names no campaign | The same |
| `signed-out` | The server closes it straight after (`disconnect` with reason `io server disconnect`) | Do not reconnect: a new connection would be refused. Sign in again |

Before this event existed the server sent an `error` with the reason instead ("You are no longer a member of this campaign", "This campaign was deleted", or the sign-in's reason); it no longer does.

#### `user.joined`
**Direction:** Server → All Campaign Members (except sender)
**When:** User authenticates to campaign
**Payload:**
```typescript
{
  userId: string;
  timestamp: string;
}
```

#### `user.left`
**Direction:** Server → All Campaign Members
**When:** User disconnects, or authenticates the same connection into another campaign
**Payload:**
```typescript
{
  userId: string;
  timestamp: string;
}
```

> **Note:** neither `user.joined` nor `user.left` writes a chat message any more.
> They used to, and because they fire on every socket authentication and every
> disconnect — so on each page load, refresh and momentary drop — the chat log
> filled with notices. Presence is reported by `presence.state` instead.

#### `presence.state`
**Direction:** Server → All Campaign Members
**When:** Anyone joins or leaves, a member is removed or leaves the campaign, and in reply to `presence.request`
**Payload:**
```typescript
{
  campaignId: string;
  onlineUserIds: string[];   // distinct users with at least one live socket
}
```

The **whole set** is sent rather than a join/leave delta, so a client that missed
an event cannot drift out of step. A user may hold several sockets at once (two
tabs); they appear once in the list and stay in it until their last socket goes,
which is why this is derived from room membership rather than a counter.

#### `presence.request`
**Direction:** Client → Server
**Purpose:** Ask for the current set — for a view that mounted after the last
push and would otherwise show everyone offline until somebody moved.
**Payload:** None. The reply goes to the requesting socket alone.

---

### Heartbeat Events

The web client relies on Socket.io's own heartbeat and does not send `ping`. A script may send it to check that its connection still answers; the answer does not check the session. It is answered at most 10 times a second per user (see [Flood ceilings](#fog-lighting-and-explored-memory)).

#### `ping`
**Direction:** Client → Server
**Purpose:** Check connection health
**Payload:** None

#### `pong`
**Direction:** Server → Client
**Purpose:** Respond to ping
**Payload:**
```typescript
{
  timestamp: string;
}
```

---

### Error Events

#### `error`
**Direction:** Server → Client
**When:** Any operation fails
**Payload:**
```typescript
{
  message: string;  // Human-readable error message
}
```

**Common Errors:**
- "Unauthorized" - Not signed in, or the sign-in has ended or is older than 30 days, or the account is an administrator past the two-factor deadline; the server then closes the connection
- "Not authenticated to a campaign" - Must call `authenticate` first
- "You do not have permission to move this token" - Permission denied
- "Token position out of bounds" - Invalid coordinates
- "Map not found" - Invalid map ID
- "Too many … at once. …" - A flood ceiling was reached; sent once, then further refusals are silent for ten seconds (see [Flood ceilings](#fog-lighting-and-explored-memory))
- "Rate limit exceeded: too many dice rolls at once. Wait a few seconds, then roll again." - The `dice.roll` ceiling was reached; sent once in the same way
- "Too many Mistwarden tabs or devices are open on this account at once (the most is 40). Close one, then reload this page." - The user already holds 40 open sockets; the server then closes this connection
- "The instance is being restored from a backup. Try again in a minute; …" - A new connection made while a backup is being restored; the server closes it (see [Prerequisites](#prerequisites)). Connections already open are sent `campaign.access.revoked` instead
- "Text cannot contain the null character (U+0000)." - The event's payload holds U+0000 somewhere, in any text or key, which the database cannot store. Every event is checked before its handler reads it, and one holding the character is not carried out. An event sent with an acknowledgement is answered `{ ok: false, error }` with this message through it every time, and sends no `error`; without one, `error` is sent once in ten seconds for the connection, and further refusals are silent until then, as for a flood ceiling

`error` only goes from the server to the client. Socket.io does not reserve the name, so a client can emit an event called `error`; the server ignores it, answers nothing, and writes none of its payload to the log.

---

## Token Movement — a worked example

The one subsystem documented end to end, kept because the three-event
start/move/end flow is the pattern the others follow. It is not the only
subsystem; see the [Event Inventory](#event-inventory) for the full list.

### Event Flow

```
┌─────────────────────────────────────────────────────────────┐
│                 Token Movement Lifecycle                     │
└─────────────────────────────────────────────────────────────┘

1. token.move.start
   ↓
   Client begins dragging token
   Server validates permission
   Server broadcasts to others

2. token.move (many times, throttled to 60fps)
   ↓
   Client sends position updates
   Server validates bounds
   Server broadcasts to others

3. token.move.end
   ↓
   Client finishes dragging
   Server validates permission & bounds
   Server updates database
   Server sends the final position as token.moved: on an unlit map to
   everyone the map fetch would send the token to; on a lit map to the GM
   and to each player who can see it, followed by token:appeared, while a
   player who cannot is sent token:disappeared; a hidden token's position
   reaches GMs only
```

### token.move.start

**Direction:** Client → Server
**Purpose:** Signal that user is starting to drag a token
**Payload:**
```typescript
{
  tokenId: string;  // UUID of token
  mapId: string;    // UUID of map
}
```

**Permission:**
- GM can move any token
- Player can move tokens where `controlledBy === userId`
- Spectator cannot move tokens, including one still named in a token's
  `controlledBy` from before they were demoted
- Nobody but the GM while the session is paused or has ended (campaign
  status `PAUSED` or `INACTIVE`): a player's `token.move.start` and
  `token.move.end` answer `error`, and their `token.move` frames are dropped.
  A refused `token.move.end` is also answered with a `token.moved` carrying
  the token's stored position and `movedBy: null`, to the sender and to
  everyone the drag's frames went to, since a pause can land mid-drag after
  those screens have drawn the frames and the drop. So is a drop refused
  because the sender may not move the token or act on its plane, whether
  that changed after the drag began or the drag's own `token.move.start`
  was refused too; when the sender has no accepted `token.move.start` for
  the token, only the sender is sent the correction. The correction goes
  only to those the map fetch would send the token to now, sight on a lit
  map included, so a token hidden or moved to the other plane since the
  drag began is not placed on anyone's screen. On a lit map, a screen whose
  frames took the token away is sent `token:appeared` with it first, and
  one whose frames brought the token into sight but cannot see where it
  stands is sent `token:disappeared`
- One connection's `token.move.start` and `token.move.end` for the same
  token are handled one after the other, in the order they arrive, so a
  drop sent right behind its pick-up (as the web client's arrow keys send
  the two) is judged after the pick-up, and the pick-up's broadcast reaches
  others before the drop's. Events for different tokens do not wait for
  each other

**Validation:**
- `tokenId` and `mapId` must be non-empty strings (`error` "tokenId and mapId required" otherwise)

**Broadcast:** `token.move.start` to the members the map fetch would send this token to (every GM; a player only if the token is visible and on a plane they can see), the sender excluded; on a lit map, only to those who can see the token where the drag begins. Who may be sent the drag at all, and on a lit map each player's line of sight, gets decided on this event or the first frame, and the drag's frames reuse it; it is decided again when the token is hidden, shown or moved to the other plane mid-drag, and at least once a second, so a player who changes plane or leaves the map the table is on stops receiving the frames within a second, and on a lit map a wall, door, light or token of theirs that changes counts within a second. Each frame's position is tested against the sight decided last. `movedBy` names the mover; while the token is obscured it is null for anyone but the GM and the mover, since its controller is part of what obscuring hides.
**Broadcast Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  movedBy: string | null;
}
```

**Example:**
```javascript
socket.emit('token.move.start', {
  tokenId: 'token-123',
  mapId: 'map-456'
});

// Other clients receive:
socket.on('token.move.start', (data) => {
  console.log(`${data.movedBy} started moving token ${data.tokenId}`);
  // Show drag indicator on UI
});
```

---

### token.move

**Direction:** Client → Server
**Purpose:** Update token position during drag
**Throttling:** the server passes on at most one `token.move` per 16 ms (about 60 a second) from each connection; frames that arrive inside that window are merged into the last one, without an answer. A user's frames are also held to 150 a second across all their connections, dropped without an answer past that (see [Flood ceilings](#fog-lighting-and-explored-memory)). The web client sends no more than one frame every 16 ms.
**Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  x: number;        // Grid column, in squares (whole ones where the map's tokens snap)
  y: number;        // Grid row, in squares (whole ones where the map's tokens snap)
}
```

**Permission:** the same as `token.move.start`, and checked again here on every
event. Nothing server-side ties a start event to the moves that follow it, so
the check on the start cannot stand in for this one.
- GM can move any token
- Player can move tokens where `controlledBy === userId`
- Spectator cannot move tokens

Once the position is on the map (see Validation), a move the sender is not
allowed to make is dropped without an `error`, because this fires up to 60 times
a second and one error per frame would be its own problem. `token.move.end`
answers properly.

**Validation:**
- Coordinates must be finite numbers, counted in grid squares; a frame
  between squares is dropped where the drop would be refused (below), unless
  it is where the token stands (a cancelled hold), and relayed to hundredths
  otherwise
- X must be >= 0 and < map.width (the map's width in squares)
- Y must be >= 0 and < map.height (the map's height in squares)
- A position off the map is answered with `error` "Token position out of bounds" on every frame, and this check comes before the permission check, so a sender who may not move the token gets it too. Other invalid data (a missing id, a coordinate that is not a number, a map the sender may not read) is ignored without an answer

**Broadcast:** `token.moved` to the members the map fetch would send this token to (every GM; a player only if the token is visible and on a plane they can see), the sender excluded. On a lit map each frame goes to the GM and to the players whose tokens can see the token at that frame's position, tested against the line of sight decided for the drag (see `token.move.start`). A player who had the token and cannot see the frame's position is sent `token:disappeared` instead, once, and no frames while it stays out of their sight. A player who does not have the token and can see the frame's position is sent `token:appeared` first, with the token at that position and only the fields they may have, then the frame; this is also how a cancelled drag's last frame gives the token back to a player who lost sight of it on the way. The drop (`token.move.end`) then decides as before.
**Broadcast Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  x: number;
  y: number;
  dragging: true;          // always set on a frame; absent on the drop
  movedBy: string | null;
}
```

**Throttling Implementation:**

Frames sent faster than one every 16 ms are not all passed on: the first goes
out at once, then at most one every 16 ms, always the latest one sent, so the
last frame of a drag is never lost.

```typescript
// Server-side (utils/throttle.ts), one per connection
const handleTokenMove = throttle(async (socket, data) => {
  // Validate and broadcast
}, 16); // 16ms = ~60fps

socket.on('token.move', (data) => {
  handleTokenMove(socket, data);
});
```

**Client-Side Best Practice:**

> A frame is marked `dragging: true`, and the drop's `token.moved` is not. Treat a frame as where the token is being carried: draw it there, but keep the token's position, and so the sight, lighting and explored memory that follow from it, where it was until the drop arrives. A frame that returns the token to its own position ends the hold.
>
> A cancelled drag must send one more `token.move` back to the square the token was picked up from. The server writes nothing for a cancel, and without that frame every other client keeps showing the last position it received.

```javascript
// Positions are grid squares, not pixels. pointerToMapPixels stands for
// whatever undoes the canvas's pan and zoom; gridSize is pixels per square.
function toSquare(event) {
  const { px, py } = pointerToMapPixels(event);
  return { x: Math.floor(px / currentMap.gridSize), y: Math.floor(py / currentMap.gridSize) };
}

// Send updates as the pointer moves, at most one every 16 ms. The server
// passes on no more than that from one connection and merges the rest into
// the latest, so frames sent faster are bandwidth for nothing.
let lastFrameAt = 0;
function onMouseMove(event) {
  const now = performance.now();
  if (now - lastFrameAt < 16) return;
  lastFrameAt = now;

  const { x, y } = toSquare(event);

  socket.emit('token.move', {
    tokenId: currentToken.id,
    mapId: currentMap.id,
    x,
    y
  });
}

// Receive updates. The sender is left out of drag frames, so apply every
// token.moved: one naming yourself confirms your drop, and one after a refused
// drop puts the token back.
socket.on('token.moved', (data) => {
  updateTokenPosition(data.tokenId, data.x, data.y);
});
```

---

### token.move.end

**Direction:** Client → Server
**Purpose:** Finalize token position and save to database
**Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  x: number;        // Final grid column, in squares
  y: number;        // Final grid row, in squares
  with?: Array<{ tokenId: string; x: number; y: number }>;  // The other tokens dropped in the same action, at most 200
  placeAnyway?: true;                                       // GM only: past the creature's speed, and not counted
  drag?: string[];                                          // The creatures the first token grapples and takes along, 1 to 8
}
```

**Permission:**
- Same as `token.move.start`, for every token of the drop
- GM can move any token
- Player can only move assigned tokens
- `placeAnyway` from anyone but the GM answers `error` ("Only the DM can place a token past its speed")

**All or none:** the tokens in `with` are written together with the first, or, where any one of them is refused, none is and all are put back. One that was deleted meanwhile is left out.

**The creature's speed:** while the campaign's `automation.movement` is on, the creature whose turn it is cannot be moved farther than the feet it has left (`services/movement.ts`): its speed, the same again with Dash, less `movementFt`. A creature with several speeds has that left of each of them; a move one of them allows is counted, whichever `economy.moving` names (climbing and swimming do not fall back on walking, and a prone creature only crawls). The drop is judged under the map's lock before it is written, so a refused one sets nothing off, and the tokens are put back as below. A player is answered `error` with the reason ("That is 45 ft, 20 ft left this turn"), the GM `token.move.refused` (`{ tokenId, mapId, x, y, with?, drag?, reason }`, to that socket only), and may send the same drop again with `placeAnyway`. Not judged: a creature whose turn it is not, one carried by its mount, a teleport, a creature with no known speed (its feet are counted). A player's position change over REST is held to the same limit (409), and so is a change of `elevation`, whose feet are added.

**A grappled creature taken along:** `drag` names creatures the first token grapples (`services/drag.ts`). Without it none comes along, and the grapple ends once the creature is out of the grappler's reach, whichever of the two moved. Each ends in the same place beside the grappler, else in the nearest free one within its reach, moved in a straight line as a push is: a wall, the map's edge or another creature stops it, and out of reach its grapple ends (the GMs are told in an `effect.hook`). Dead creatures and those at another height take no place, nor, for a player's drag, does a creature the player is not sent or that the manual fog covers: the GMs are told where one is dragged into its space. It spends no feet and provokes nothing. Each foot costs the grappler double, difficult terrain included, unless every creature it takes along is two or more sizes smaller. An id that is not there, or that a player is not sent, answers `error` "Token not found"; a creature this token does not grapple, or that stands out of its reach before the move, "That creature is not grappled by the one you move"; one that is in `with` too "Invalid token move data". Nothing moves then, and the places of the creatures named are sent back with the token's own. Each dragged token has its own `token.moved`.

**A frightened creature** (`services/bindingSources.ts`): where the source of its fear is known (the effect that gives the condition, or `condition.source`) and `automation.conditionsOnRolls` is `auto`, a player's move that ends closer to it, in feet as the map counts them, is refused: `error` "You cannot move closer to what frightens you.", 409 over REST. In `suggest` it stands, and the mover and the GMs are sent an `effect.hook`. A GM's move is never refused, only told to the GMs. A source the player is not sent whole, or that the manual fog covers, refuses nothing: the GMs alone are told. Not judged: a push, a drag, a teleport, `placeAnyway`.

**Walls and locked doors** (`services/doorLocks.ts` `playerMoveRefused`): a player's drop that one of them stops is put back with `token.moved`, and then answered with `error` "A wall or a shut door is in the way.", whatever stands there and whether the player sees it; where several tokens were dropped the name of the player's own token that is stopped stands before it ("Mirel: A wall ..."). The REST token route answers 403 with the same sentence, for a `position` and for a `mountedOn`, which is a move to the mount's square. The GM's drop is not judged, nor are teleports, pushes and drags along.
- A `door-locked` door that is not secret, on every map: each token that moves, by its centre. It stands only where the straight line does not cross the door or the way its `token.move` frames took is clear. On a square map no move ends with the token across the door (the door within its squares, its lower left square and its centre not on one side of it). One that stands so already, or hangs over the map's edge, has grown there: it goes by its lower left square, the one it grew from, and stays on that side.
- Walls, windows and every shut door, secret ones included, on a map with `lightingEnabled` while the campaign's `rules.wallsStopPlayers` is not false (`services/wayRound.ts`), not for tokens on the spirit layer: the drop stands when the straight line is clear, when the way its frames took is, or when a way from square to square (hex to hex) exists that is at most 3 squares longer than that way, or than the straight line where no frames came. A token is judged by the centre of each square it covers (on a hex map by its hex), of which one that gets there is enough, so one that straddles a wall may leave it on either side. Each token of `with` is judged; a rider and its mount are judged as the mount, whichever is sent.

**The way of a move:** on a square map with `automation.movement` on `auto`, the move of the creature whose turn it is takes the cheapest way of squares (`cheapestWay` in `utils/movementCost.ts`, the same file the ruler draws from): round difficult terrain and creatures where that costs less, along the straight line where it costs the same. No way within the feet left answers "No way leads there with the N ft left this turn: creatures stand in the way"; a move too long for them even over open ground answers "That is X ft, N ft left this turn", whoever stands there. Areas and opportunity attacks follow this way, so an area on it is met as it is crossed, and one card is offered per foe whose reach it leaves, with the square it was left from. Its feet are counted without a look at the walls. Hex maps, moves outside the own turn, riders and `manual` have no known way: feet by the straight line, areas crossed on it as a card for the GM.

**Other creatures' spaces:** by the same rule, at the same moment and in the same way, a move cannot end in another creature's space ("Another creature stands there: a move cannot end in its space"), and each space on its way is difficult terrain. A foe's space is closed, unless one of the two is at least two sizes larger, the mover has Halfling Nimbleness (any larger creature), or its stat block says it enters spaces; a foe only where every player who is sent the mover knows the two are on opposing sides. Not in the way: its mount and riders, another rider of its mount, for the end of the move a Tiny creature the same player controls, the tokens dropped with it, objects, dead creatures, a creature above or below its height, and where a stat block says so (Swarm and the like). A creature the mover is not sent, or that stands under the map's manual fog and is not theirs, refuses nothing, and one that is so for any player who is sent the mover costs nothing: the GMs are told in an `effect.hook` (`{ effect: 'Movement', text, tokenId }`).

**Validation:**
- `tokenId` and `mapId` must be non-empty strings, and the coordinates finite numbers (`error` "Invalid token move data" otherwise)
- Whole squares, unless the map lets the mover place freely, judged from the map under its lock: anyone on a square map whose `snapTokens` is false, the GM alone on one whose is true, nobody on a hex map. Otherwise `error` "Invalid token move data", and the token is put back with `token.moved` as for the refusals below. A position between squares is stored to hundredths
- Position must be within map bounds
- Token must exist
- User must have permission
- A drop whose footprint (the token's `size`) would hang off the far edge is moved back until it fits, as the client does before sending; the stored position and every `token.moved` carry the corrected `x` and `y`

**Database Update:**
- Updates `Map.tokens` JSON array
- Persists final position

**Broadcast:** `token.moved` to the members the map fetch would send this token to (every GM; a player only if the token is visible and on a plane they can see), the sender included. On a lit map the GM's sockets get `token.moved`, and each of those players is tested against their sight where the token stopped: one who sees it gets `token.moved` and then `token:appeared` (with the token as that player is sent it: never notes or a stat block, hit points only when its bar is on or the token is theirs, else `down: true` at 0 or fewer, darkvision only for their own, and an obscured token as a shape with no identity), and one who does not gets `token:disappeared`. When the token is one of that player's own, whoever moved it, their sight has moved with it, so they are also sent `token:appeared` or `token:disappeared` for every other token they may have, their own tokens apart, as their new sight decides. A hidden token's final position reaches GMs only. `movedBy` is null for anyone but the GM and the mover while the token is obscured.
**Broadcast Payload:**
```typescript
{
  tokenId: string;
  mapId: string;
  x: number;
  y: number;
  movedBy: string | null;
}
```

**Why broadcast to sender?**
Provides confirmation that database update succeeded. Client can use this to:
- Remove "saving..." indicator
- Revert if position doesn't match expected
- Handle optimistic UI updates

**Example:**
```javascript
// Client finishes drag
function onMouseUp(event) {
  const { x: finalX, y: finalY } = toSquare(event);  // whole squares where the map's tokens snap

  socket.emit('token.move.end', {
    tokenId: currentToken.id,
    mapId: currentMap.id,
    x: finalX,
    y: finalY
  });

  // Show "Saving..." indicator
  showSavingIndicator();
}

// Receive confirmation
socket.on('token.moved', (data) => {
  // Remove "Saving..." indicator
  hideSavingIndicator();

  // Update UI with final position
  setTokenPosition(data.tokenId, data.x, data.y);

  console.log('Token saved:', data);
});
```

A carried token's release comes from its carrier. When a socket disconnects
partway through a drag, or leaves the campaign while its connection stays open
(its member removed or leaving, or the socket authenticating into another campaign),
every socket its frames reached is sent `token.moved`
with the token's stored position and `movedBy: null`, or `token:disappeared`
where that socket would not be sent the token now (decided from the map as it
is then, so a token the GM has since hidden or moved to the other plane is not
given away), and no screen keeps drawing it at the last frame.

---

## Fog, lighting and explored memory

Three things decide what a player's map shows, and each has one source of truth.

**Flood ceilings.** Every event below has a per-user ceiling, counted across all of that user's sockets, so opening more connections does not multiply it. They are abuse ceilings. Every event whose row says "`error` once", and `exploration:reveal`, has a ceiling at least five times the busiest real use of that event, from the web client at a fast table or from the community MCP bridge, so nobody playing reaches one; a test plays that use and fails if one drops below five times it. The silent ceilings are not all held to that: `token.move` allows 150 frames a second against about 60 a second from one drag, `drawing:preview` 60 frames a second against the draw tool's 20, and `map.ping` is kept low on purpose, since a ping is a deliberate gesture. An event past its ceiling changes nothing. Where the table says "`error` once", the socket that sent it gets one `error` saying so (the text says what was refused and what to do: most start "Too many", and the dice refusal starts "Rate limit exceeded"), and any further refusals of that event on that socket in the next ten seconds are silent. Nothing is logged per refusal, so a flood fills neither the socket nor the log. A `dice.roll` is counted before its contents are checked, so a malformed roll, or one from a spectator, uses the allowance as a valid one does.

| Event | Ceiling per user | Past it |
| --- | --- | --- |
| `authenticate` | 50 every ten seconds; a page joins once per socket and again after each reconnect | `error` once |
| `chat.message` | 50 a second and 300 a minute; the campaign's chat cooldown, when the GM turns it on, applies as well | `error` once; a message sent with an acknowledgement is refused through it, every time |
| `character.hp.update` | 50 a second | `error` once |
| `character.hp.temporary` | 20 a second | `error` once |
| `character.hitdice.spend` | 50 a second | `error` once; through the acknowledgement when there is one |
| `character.die.grant` | 20 a second | `error` once; through the acknowledgement when there is one |
| `character.lasting.give`, `character.lasting.end` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `character.form.start`, `character.form.revert` | 10 a second, each | `error` once; through the acknowledgement when there is one |
| `character.form.view` | 20 a second | `error` once; through the acknowledgement when there is one |
| `character.form.options` | 5 a second and 20 a minute | `error` once; through the acknowledgement when there is one |
| `effect.apply`, `effect.end`, `effect.accept`, `effect.hide`, `condition.source` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `economy.use`, `economy.set`, `economy.equip`, `contest.start`, `contest.roll`, `stealth.roll.group`, `stealth.ask.party`, `stealth.clear`, `stealth.compare`, `surprise.suggest`, `encounter.start`, `encounter.join`, `encounter.dismiss`, `encounter.reset`, `initiative.ask.all`, `chase.start`, `chase.add`, `chase.remove`, `chase.edit`, `chase.complication`, `chase.escape`, `chase.settle`, `chase.end`, `chase.move`, `chase.endTurn`, `chase.undo`, `rest.wake`, `travel.pace.clear`, `reaction.resolve`, `ready.fire`, `token.teleport`, `token.push`, `area.move` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `item.ammo.spend`, `item.ammo.recover`, `item.charges.cast`, `item.scroll.read`, `item.use`, `item.drunk`, `item.burning` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `undo.take` | 50 a second | `error` once; through the acknowledgement when there is one |
| `item.identify.ask` | 5 every ten seconds | `error` once; through the acknowledgement when there is one |
| `effect.escape` | 5 a second | `error` once; through the acknowledgement when there is one |
| `check.roll`, `stealth.roll`, `chase.search`, `chase.initiative` | 50 a second and 200 a minute, each | `error` once; through the acknowledgement when there is one |
| `feature.heal`, `feature.chance`, `feature.use` | 10 a second, each | `error` once; through the acknowledgement when there is one |
| `effect.mark` | 20 a second | `error` once; through the acknowledgement when there is one |
| `effect.dispel` | 10 a second | `error` once; through the acknowledgement when there is one |
| `antimagic.list` | 50 a second | `error` once; through the acknowledgement when there is one |
| `effect.defied` | 50 a second | `error` once; through the acknowledgement when there is one |
| `effect.giveBack` | 20 a second | `error` once; through the acknowledgement when there is one |
| `check.request`, `check.answer`, `check.close`, `rest.decline` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `affliction.apply`, `affliction.advance` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `breath.out` | 50 a second | `error` once; through the acknowledgement when there is one |
| `token.fall`, `token.unseat` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `token.damage` | 20 a second | `error` once; through the acknowledgement when there is one |
| `undead.turn` | 5 a second | `error` once; through the acknowledgement when there is one |
| `event.prompt.close` | 50 a second | `error` once; through the acknowledgement when there is one |
| `undead.turn.resolve` | 50 a second | `error` once; through the acknowledgement when there is one |
| `undead.weakness` | 20 a second | `error` once; through the acknowledgement when there is one |
| `token.creature.get` | 30 a second | `error` once; through the acknowledgement when there is one |
| `token.creature.update` | 20 a second | `error` once; through the acknowledgement when there is one |
| `combat.request` | 10 a second | `error` once; through the acknowledgement when there is one |
| `combat.save`, `combat.damage`, `combat.resolve`, `combat.apply`, `combat.spare`, `combat.undo` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `token.move.start` | 30 a second | `error` once |
| `token.move.end` | 30 a second, a budget of its own | `error` once |
| The GM's events: `map.change`, `atmosphere.audio.set`, `atmosphere.control`, `vibe.update`, `spirit_layer.toggle`, `spirit_layer.style_change`, `spirit_layer.token.toggle`, `initiative.add`, `initiative.remove`, `initiative.set`, `initiative.reorder`, `initiative.start`, `initiative.next`, `initiative.previous`, `initiative.nextRound`, `initiative.end`, `initiative.lair.set`, `initiative.lair.use`, `lair.regional.get`, `lair.regional.roll`, `token.facts.get`, `token.fact.share`, the GM's own `initiative.roll`, `initiative.rollGroup`, `dice.clearHistory`, `exploration:reset`, `time.pass` | 50 a second, each | `error` once |
| `drawing:add` | 20 a second and 300 a minute; each is a write under the map's lock | `error` once; an add sent with an acknowledgement is refused through it, every time |
| `drawing:remove` | 20 a second | `error` once; through the acknowledgement when there is one |
| `drawing:clear_mine` | 5 every ten seconds | `error` once; through the acknowledgement when there is one |
| `drawing:clear` | 5 every ten seconds, a budget of its own | `error` once; through the acknowledgement when there is one |
| `area:add` | 20 a second and 300 a minute; each is a write under the map's lock | `error` once; an add sent with an acknowledgement is refused through it, every time |
| `area:remove` | 20 a second | `error` once; through the acknowledgement when there is one |
| `area:clear` | 5 every ten seconds | `error` once; through the acknowledgement when there is one |
| `trigger.resolve` | 50 a second | `error` once; through the acknowledgement when there is one |
| `trigger.fire` | 50 a second | `error` once; through the acknowledgement when there is one |
| `trap.notice` | 50 a second | `error` once; through the acknowledgement when there is one |
| `door.notice` | 50 a second | `error` once; through the acknowledgement when there is one |
| `trap.state` | 50 a second | `error` once; through the acknowledgement when there is one |
| `trap.disarm` | 50 a second | `error` once; through the acknowledgement when there is one |
| `trap.sense` | 50 a second | `error` once; through the acknowledgement when there is one |
| `door.try` | 5 a second | `error` once; through the acknowledgement when there is one |
| `door.knock` | 5 a second | `error` once; through the acknowledgement when there is one |
| `siege.step`, `siege.undo`, `wall.attack`, `wall.attack.damage` | 10 a second, each | `error` once; through the acknowledgement when there is one |
| `wall.damage`, `wall.dismiss` | 50 a second, each | `error` once; through the acknowledgement when there is one |
| `token.move` (drag frames) | 150 a second; the server also passes on at most one frame per 16 ms per socket | dropped silently |
| `initiative.endTurn` | 20 a second | `error` once; through the acknowledgement when there is one |
| `dice.roll` | 50 a second and 200 a minute; a spectator's roll is counted, then refused before its fields are read. A player's `initiative.roll`, every `deathSave.roll` and every `concentration.roll` count against the same budget, before anything in them is checked | `error` once, starting "Rate limit exceeded"; a roll sent with an acknowledgement is refused through it, every time, which the web client's dice panel waits out |
| `dice.hand` | 20 a second | `error` once; through the acknowledgement when there is one |
| Wall and light edits (`wall:add`, `wall:remove`, `wall:update`, `walls:replace`, `light:add`, `light:remove`, `light:update`, `lights:replace`) | 40 a second between them; a player's edit is counted before it is refused as the GM's, so a player is told "Only GMs can …" at most 40 times a second | dropped silently; a `wall:add`, `walls:replace` or `light:add` sent with an acknowledgement is refused through it, every time |
| `fog:operation` | 10 a second | dropped silently |
| `exploration:reveal` | 65 a second, five times the 13 reports one sight of the largest map is sent in, so four tabs of one player seeing it at once are all taken; what they report is written at most once a second per map and user | dropped silently |
| `map.ping` | 10 every ten seconds | dropped silently |
| `ping` | 10 a second; the web client never sends it | `error` once |
| `atmosphere.track.ended` | 10 every ten seconds; a page reports once for each track that ends on it | `error` once |
| `atmosphere.queue` | 50 a second, as the GM's events; a player's adds are also held to 6 a minute and 5 items in the queue | `error` once; the per-player limits answer `error` every time |
| `atmosphere.listening` | 10 every ten seconds; a page reports on joining and when its sound is turned on | `error` once |
| `atmosphere.state.request` | 10 every ten seconds; a page asks on joining and when it is shown again | `error` once |
| `drawing:preview` (preview frames and the laser pointer) | 60 a second, every stroke and socket together; the draw tool sends at most 20 | dropped silently |
| The requests a client makes when it opens a map or reconnects (`walls:request`, `lights:request`, `fog:request_state`, `exploration:request`, `drawings:request`, `presence.request`, `initiative.request_state`, `effects.request_state`, `chase.request_state`, `weather:request`) | 5 a second, each; a client sends each once per load | dropped silently |

An `initiative.request_state` while nothing is in the order is answered from memory without any database work.

**Connections per user.** One user may hold at most 40 sockets open at once, in every campaign together; each campaign page is one, and a connection that dropped without closing counts until its heartbeat times out, up to 85 seconds later. The next one is answered with `error` ("Too many Mistwarden tabs or devices are open on this account at once …") and closed before it can join anything. Every fan-out to a campaign is worked out per socket, so this bounds how far one account can multiply what everyone else's events cost.

**Every event from one socket.** Besides each event's own ceiling, one socket may send at most 500 events a second, every event together, those no handler takes included; a page at a fast table sends under 80. Past that, an event is dropped before any handler reads it, and one sent with an acknowledgement is not answered; the socket gets one `error` ("Too many messages at once from this page, so some were dropped. …") and any further ones in the next ten seconds are silent. This is counted per socket, and the ceilings above per user. `authenticate` and the requests a page sends to load a map (`walls:request`, `lights:request`, `fog:request_state`, `exploration:request`, `drawings:request`, `presence.request`, `initiative.request_state`, `effects.request_state`, `weather:request`) are neither counted nor dropped, since socket.io sends them after whatever a page queued while its connection was down; their own ceilings bound them.

**A client that does not read.** The server holds what it cannot send yet to a socket whose client is not reading, and ends that connection once more than 10,000 packets, or 16 MiB of them, wait, or once the account has more than 32 MiB waiting over all its connections together; the connection whose send takes it past is the one ended. A page that far behind reconnects and asks for the table again, as after any dropped connection. A whole state (`fog:updated`, `fog:cells`, `walls:replaced`, `lights:replaced`, `drawings:state` and `exploration:state`, for one map, and one member's memory) still waiting for a socket, with nothing but other whole states queued after it, is dropped when a newer one of the same is sent: the page gets the newest alone. One with anything else queued after it stays, so the two arrive in order.

**A chat message can be answered.** `chat.message` takes `content` (text, up to 2000 characters before it is trimmed), `type` (`PLAYER` or `GM`, and `DM`, the GM's type as versions before 1.7.0 sent it, is read as `GM`; only the GM's choice counts, and a player's message is always `PLAYER`), `clientId` and `recipientId`. Pass an acknowledgement function as the last argument and the server answers it once: `{ ok: true, id }` with the stored message's id, or `{ ok: false, error }` with the refusal (`Message content required`, `Message too long. Maximum 2000 characters.`, `Rate limit: wait <n>s between messages.` from the campaign's cooldown, the flood ceiling's message, and the rest), and sends no `error` event for that message. Without one, a refusal is an `error` event, as for every other event. `clientId` is the sender's own name for the message, 1 to 64 letters, digits, hyphens or underscores: it comes back on the sender's own copy of the broadcast, so a client can match the copy it showed while sending, and a message sent again with the same `clientId` within 10 minutes is not stored or sent again, and is answered with the first message's id. The broadcast is sent to each member's sockets one by one; every member is sent a message to everyone.

**A whisper goes to two people.** `chat.message` with `recipientId`, the user id of a member of the campaign, is a whisper to them: it is stored as type `WHISPER` naming them, whatever `type` was sent, and the broadcast, which then carries `recipientId` and `recipientName` too, is sent to the sender's sockets and the recipient's sockets in this campaign and to nobody else. The GM is sent a whisper only when they are one of the two, and a connection the recipient has open to another campaign is not sent it. Any member may whisper, spectators too, to any current member but themselves. A whisper to yourself is refused with `You cannot whisper to yourself`; one to someone who is not a member of the campaign, or with a `recipientId` that names nobody or is not a user id, with `That person is not in this campaign`. Nothing is stored for a refused whisper, and it does not use up the sender's chat cooldown; a whisper that is sent counts against the cooldown and the flood ceiling as any message does. A resent `clientId` is answered with the first message's id even if the recipient has left since. The chat history (`GET /api/campaigns/:campaignId/messages`) follows the same rule.

**A dice roll and a clear of the history can be answered.** Pass an acknowledgement function with `dice.roll` and the server answers it once: `{ ok: true, id }` with the stored roll's id, or `{ ok: false, error }` with the refusal (the ones below, `Spectators cannot roll dice`, `Invalid dice expression: …`, the flood ceiling's "Rate limit exceeded" message), and sends no `error` event for it. `dice.clearHistory` takes one the same way and answers `{ ok: true }` or `{ ok: false, error }` (`Only the GM can clear roll history`). Without one, refusals are `error` events. The web client sends every roll with one, so a refusal shows where the roll was made, and spends a hit die (`character.hitdice.spend`) only after its roll is answered `ok`.

**A character's hit points and hit dice.** `character.hp.update` takes `characterId` and `delta`, a whole number from -100000 to 100000 (anything else answers `error` with `delta must be a whole number of hit points from -100000 to 100000`), and answers an acknowledgement when one is passed: `{ ok: true, regained? }`, `regained` for a positive `delta` being the hit points in play it gave (a form's in a form; none for a sheet without a stored `hp.current`; to a player no more than up to the maximum they are sent), or `{ ok: false, error }`; a sheet at a table sends its healing and damage this way, never a number it worked out; `character.hitdice.spend` takes `characterId` and the pool's `index`, and answers an acknowledgement when one is passed (`{ ok: true }` once the sheet is sent, or `{ ok: false, error }`). With `heal: true` the die is taken under the row's lock before it is rolled, so of two spends of the last die only one rolls; a roll that fails gives it back. Both act only on a character of the socket's campaign, as the REST routes judge it: the character names the campaign and its owner is still a member (otherwise `Character is not in this campaign`). For 5E and Fantasy d20 a negative `delta` is damage and takes temporary hit points first; the `character.hp.updated` it sends carries the new `temp`, and the hit points stop at 0 and at the maximum. Every `character.hp.updated` and the roster carry a 5E sheet's maximum with the effects in force: a GM's the real one, anyone else's without the effects hidden from the players, their `hp.current` no higher than that maximum (the same in a whole sheet they are sent). A player's typed `current` that is the number they were sent leaves the stored one as it is, as a saved sheet does. A Horror d100 character's stop at the maximum alone: damage greater than what is left takes them below 0, and `hp.current` is then a negative number. `character.hp.temporary` takes `characterId` and `temporary`, a whole number from 1 to 99,999 (otherwise `temporary must be a whole number of hit points from 1 to 99,999`), and gives a 5E or Fantasy d20 character that many temporary hit points in place of any it has: they never add together, and keeping the ones it has is sending nothing. It acts on the same characters, for the same people, as `character.hp.update`, and sends `character.hp.updated` the same way. A Horror d100 character, whose sheet keeps no temporary hit points a grant could add to, answers `Horror d100 sheets keep no temporary hit points`, a character of any other system `Temporary hit points are not tracked for this game system`, and a sheet with no maximum hit points `Character does not have HP tracking`.

**What a dice roll may carry.** `dice.roll` takes `expression` (text; the dice parser allows up to 200 characters), `characterName` (up to 200 characters), `purpose` (up to 300, since the sheets build it from a name, as in "<attack name> Damage (Versatile)") `secret` (true or false), and `tokenId` and `mapId` (up to 100 characters each), the token the roll is made for; all after the expression may be left out. `foretold` (`{ characterId, value }`, `value` a whole number from 1 to 20) spends one of that 5E character's foretold d20s as the roll's first d20: the expression must start with a single plain `1d20` (no keep-highest or keep-lowest), the sender must be the character's owner or the GM, and the character's stored list must hold the value, which the server takes out of it in the same locked step, so a value held once is spent once. The roll is logged with "(Foretold 17)" after its purpose, and a refusal (a value not held, another player's character, advantage) logs nothing and spends nothing. The list itself (`foretoldRolls` on the sheet) is sent to the character's owner and the GM only. One of these fields of the wrong type or over its length is answered with `error` naming it, and nothing is stored or sent; any other field is ignored. `initiative.roll` refuses an `expression` that is not text the same way.

**A damage roll's typed parts.** `dice.roll` also takes `damageParts`, a list of `{ expression, type }` in the order of the roll's expression: `1d8+4+1d4` with `[{ "expression": "1d8+4", "type": "piercing" }, { "expression": "1d4", "type": "radiant" }]`. `type` is a damage type, or null for a part of no known type. At most 8 parts, which joined with `+` are the expression; they are then stored and sent as `breakdown.parts`. Parts that do not fit, and those of a roll with `grantedDie`, `extraD20` or `dieAction`, are dropped and the roll is made without them, never refused. `damageByType` (utils/rules/effects/damageParts.ts) reads a roll back as amounts by type, or null where only the total is known.

**A 5E sheet's feature building blocks in a roll** (rules/fifthEdition.ts, utils/featureSpend.ts). `dice.roll` also takes `characterId`, the 5E character the roll is made for, with `weapon` (true or false) on a weapon's damage roll: the server applies the `reroll` rules of that character's features to the dice it rolls. A rule rolls a die showing `atMost` or less once more and the new roll stands (the d20 of an `attack`, `check` or `save`; every die of a `damage` roll, only a weapon's where the rule says `weaponOnly`; every die of a `heal` roll, where the rule names `heal`, whatever healed: `weaponOnly`, `spellOnly` and `damageType` narrow damage alone); a foretold d20 is never rolled again. Each die rolled again is listed in its term of the breakdown as `rerolls: [{ index, from, to, reason }]`, and the purpose ends with the rule's name and the dice, as in "Longsword Attack (Lucky: 1 → 14)". `grantedDie` (`{ characterId, index, die, from, featureName }`) adds a die granted to the character (its sheet's `grantedDice[index]`) to the expression as `+1d<die>` and takes it off the sheet; the purpose ends "(+d8 Bardic Inspiration from Lia)". `extraD20` (`{ characterId, featureIndex, featureName }`) spends one use of a feature with an `extraD20` rule for the roll's `kind`, and the roll is one more d20 with the expression's modifiers (`2d20kh1+5` rolls `1d20+5`); it does not go with `foretold`. Each character named is checked as `foretold`'s is: the owner or the GM, in this campaign, a 5E sheet, else `Character not found` or a refusal in words. The die or the use is taken under the character's row lock, read afresh, in the transaction that stores the roll: a die the sheet does not hold at that index, a second request for a die held once, and a feature with no use left are refused, and a roll that fails to store leaves the sheet as it was. The changed sheets go out as `character.updated`.

**Effects at the table.** An effect that ends by itself or comes from another creature is a stored row (`ActiveEffect`), not part of a character's sheet, so a whole-sheet save can neither drop nor bring one back. `effect.apply` takes `{ targets: ({ characterId } | { tokenId })[], effect, sourceCharacterId?, sourceTokenId?, clockTokenId?, concentration?, hidden? }` (up to 20 targets) and answers through its acknowledgement `{ ok: true, applied, pending }` or `{ ok: false, error }`. The GM may apply any effect to anyone. A player must name a character of their own as the source, may target only what the server sends them (a token on the map the table is showing that the role, spirit plane and lighting keep for them, and not an obscured one they do not control nor one under the map's manual fog, or a character they own or are drawn a token of), and may not send `hidden`, nor an effect whose source is a condition named `Grapple` or `Set by the DM` ("Only a won contest or the DM can put that on a creature"). On a creature they do not control the campaign's `automation.effects` decides: `auto` applies it, `suggest` (the default) holds it as a pending row that only the GM and the player who sent it are told of until `effect.accept`, and `manual` refuses it. A creature carries at most 30 effects, and a player has at most 10 proposals waiting. A token bound to a character of the campaign is the character. `effect.end` takes `{ id }`: the GM, whoever applied it, the owner of its source character, or the owner of its target character or controller of its target token may end it, and a proposal is declined the same way. `effect.hide` takes `{ id, hidden }` from the GM alone: a hidden (DM only) row is sent to no player, and showing it again sends it to them as before.\n\n`effects.state { effects }` is the whole list, sent to each member as they may see it: the GM gets everything, with where each came from and what holds it; a player gets an allowlist, with no hidden row, no turn hooks, no ids of who applied it, and the source named "Unknown" where the creature it came from is not one they are sent and drawn; where it is, its `sourceTokenId` or `sourceCharacterId` too, so the map can link a caster to its target. It follows every change, and a client asks for it again with `effects.request_state` on joining and when the tokens it is sent change. A row ends with the concentration that holds it (a failed Constitution save in the campaign's `auto` concentration mode, in the same transaction, or a sheet that stops concentrating), with a deleted token or map, and with a character that leaves the campaign. A campaign archive carries no row. `remainingRounds` counts down at each turn start of the clock token (the caster's, unless the GM names one), and at the wrap of the round where the clock token is not in the order; the GM's `time.pass { minutes }` (1 to 1440, ten rounds each) or `time.pass { rest: 'short' | 'long' }` (an hour, or eight, ending what lasts until the rest) counts it outside a fight. A turn hook that heals or damages a character goes through its hit point change; the other hooks, and any on a token, are said to the GM and the target's owner as `effect.hook { effectId, effect, text, characterId | tokenId }`.

**Optional actions and what ends by itself (5E).** Each optional action is off until the campaign's `rules` switch it on, and is refused before: `disarm` (`contest.start` kind `disarm`: the attacker rolls `attack`, the target Athletics or Acrobatics; a win is said, the item is removed by hand), `climbOnto` (kind `climb`: Athletics or Acrobatics against Acrobatics, a bigger target; a win puts "Climbing" on the climber), `overrun` (kind `overrun`: Athletics against Athletics, `slot: 'bonus'` too; a win opens the target's space to the mover for the turn, sent as `economy.passes` to the mover's controller and the GMs; an overrun without `slot` and a climb take the whole action), `shoveAside` (`shove: 'aside'`, at disadvantage: 5 feet to the side), `markFoe` (`economy.use { action: 'mark', targetTokenId }` after an attack, within 5 feet: the marker's opportunity attack on it costs no reaction, once a turn; the card says to roll with advantage), `cleave` (an `effect.hook` to the GMs alone when a melee blow drops a creature with more damage than its hit point maximum). By themselves: "Helped" ends once its creature has rolled an ability check (not under `standardActions: 'manual'`, nor by the GM's secret roll), and a healer's kit, antitoxin or failed Spell Scroll takes the turn's slot as `item.use` of basic poison does.

**Breaking free (5E).** `effect.escape { effectId, tokenId, requestId }` is the action a creature takes to get free of an effect in force on it. An effect with `escape { dc, ability? }` is a check against that DC, made with the ability it names, else with the higher of Strength (Athletics) and Dexterity (Acrobatics); a total of the DC or more frees. A grapple won in a contest (source `{ kind: 'condition', name: 'Grapple' }` without an `escape`) is that check against a Strength (Athletics) check of the creature that holds it: the server rolls both, and a tie changes nothing. The GM or the player who controls the token may ask; to a player an effect that is not there, not on that token, marked DM only, or on a token that is not theirs or not sent to them is the same `Effect not found`. An incapacitated or surprised creature is refused as for `economy.use` (the GM acts all the same and gets a `warning`; of surprise neither). In a fight it marks the action spent as the campaign's `automation.standardActions` says for a standard action, and is refused where the action is used. A success ends the effect as `effect.end` by the GM does. Sent again with its `requestId`, the first answer stands. Answered `{ ok: true, free, total, dc?, warning? }`. The roll is logged as `Escape (Strength)` or by its skill, with the label `Escape`, which carries the DC only while the campaign shows its players the target numbers. For an effect marked DM only both rolls are secret and the DMs' alone. Where the server has no bonus to read, or does not know who holds the creature, it rolls and spends nothing and says that the DM decides.

**A die one character grants another.** `character.die.grant` takes `{ fromCharacterId, featureIndex, featureName, toCharacterId }`: the giver's feature (as the sheet lists its features) with a `grant`, and a 5E character of the same campaign, anyone's, the giver's own included. The giver's owner or the GM may send it, never a spectator. One use of the feature is spent where it counts uses (none left is refused), and `{ die, from, featureName }` is added to the recipient's `grantedDice`, the die by the giver's level and `from` the giver's name; both rows are locked in one transaction. A recipient holding 10 granted dice is refused; one already holding a die from that feature and giver gets the second with a warning. It answers through an acknowledgement when one is passed, `{ ok: true, die, warning? }` or `{ ok: false, error }`, and sends both sheets as `character.updated`. Guidance or Resistance, once cast, hands out its die by the same event with `{ fromCharacterId, spell, toCharacterId }`: nothing is spent and the turn is not charged, as the cast itself is `combat.request`'s. The die names the rolls it fits (`on`), and the answer is the same.

**A roll for a token is named by the token.** With `tokenId` and `mapId`, the server reads the token: one whose name is kept from the table (obscured, name hidden, hidden, or on the spirit layer, unless the roller controls it) goes under "Unknown creature" whatever `characterName` says, and its own name is stored as `realName`, which only a GM's `dice.rolled` and `dice.rolled.secret` carry; nobody else's copy has the key. A roll for a hidden token (`visible: false`) is secret unless `secret` is sent. A player is taken at their word only for a token they are sent; any other `tokenId` is ignored, as one that is not found is, so the roll does not tell them it exists. `initiative.roll` stores and sends `realName` the same way.

**A secret roll goes to its roller and the GM.** Every roll is stored. One with `secret: true` is sent as `dice.rolled` to the socket that rolled it alone, and as `dice.rolled.secret` (the same roll with `originalRoller` and `isAuditView: true`) to the sockets of every GM other than the roller, so a GM's own secret roll reaches only the tab it was rolled in. Any other roll goes to the whole campaign as `dice.rolled`, the sender included.

**A map a player may read is the campaign's current one.** `walls:request`, `lights:request`, `fog:request_state` and `exploration:request` answer a player or spectator only for the map the campaign is showing (`currentMapId`); for any other map of the campaign they answer nothing, exactly as for a map outside it. The GM is answered for any map of the campaign. Token moves follow the same rule: a drag or drop on any other map reaches the GM's sockets only. Writes do too: a player's `token.move.start`, `token.move.end`, `wall:update` door toggle and `initiative.roll` on a map other than the current one answer `error` ("Map not found"), and their `token.move` frames, `exploration:reveal` reports and `map.ping`s there are dropped without an answer, even for a token they control; a `map.ping` naming a map outside the campaign is dropped for anyone, as is one whose `x` or `y` is not a number within 250,000 pixels of the map's corner either way (the bound on walls and lights), before it counts against the sender's ten pings. So do a map's live edits: `wall:added`, `wall:removed`, `wall:updated`, `walls:replaced`, `light:added`, `light:removed`, `light:updated`, `lights:replaced`, `fog:cells`, `map:settings:updated`, `map.pinged` and `exploration:state` from a reset reach every member for the current map and only the GM's sockets for any other. Some of them also come from the REST map routes, under the same rule: the wall routes send the `wall:*` events and `walls:replaced` (the batch add, `POST .../walls/batch`, sends one `walls:replaced` for all the walls it added, and nothing when it added none), the light routes the `light:*` events and `lights:replaced`, the map update and lighting routes `map:settings:updated`, and the fog operation the fog events. Every path follows the rule, so a map the GM has prepared but not switched to is the GM's alone. `map.change` from the GM is likewise refused (with `error`) for any map but the current one, because `map.changed` puts every client onto the map it carries; moving tokens between maps (`POST .../tokens/move`) sends `map.changed` for whichever of the two maps is current, so no client has to ask.

**Once the table leaves a map, players stop being sent its events.** Who is sent a map's events is decided as each is sent, from the campaign's current map at that moment. An event already past that check when the switch commits, such as a drag frame being worked out, can still go out within a few milliseconds of it; it carries nothing of the map the players were not just shown.

- `map.changed` carries the map's walls and lights each time, which on a large map are nearly all of it. A page that keeps them says so as it joins, `authenticate { campaignId, keepsWalls: true }`: then `mapData.wallSegments` and `mapData.lights` are each left out while they are what this same connection was last sent in a `map.changed` of the same map, and the page puts in the ones it has. What counts is the member's own copy: a door the GM locks changes nothing in a player's. Without `keepsWalls` both are always there.
- `map.changed` only ever carries the campaign's current map. A resend of a map the table has left since it was asked for is sent to nobody, the GM included, so it can never put a page back on that map.
- A drag's `token.moved` frames stop reaching players at a switch: its audience is otherwise kept for up to a second, and a frame for a map that is no longer current goes to the GM's sockets only. When the carrier lets go afterwards (a disconnect, or a move into another campaign), players are sent no `token.moved` or `token:disappeared` for it either.
- `map.deleted` (`mapId`) goes to the GM's sockets when the GM deletes a map, which is never the current one (`DELETE /api/campaigns/:campaignId/maps/:id`), so a page preparing that map can go back to the table's.
- `exploration:state` with a member's explored memory of a map reaches that member's own sockets only while the map is current; the GM sockets whose Player Preview shows them get it for any map. A GM's `exploration:reveal` naming another member (`userId`) on a map that is not current is dropped without an answer and stores nothing, as a preview shows the table's map.

**Manual fog of war** is per map, switched by `Map.fogEnabled`. While it is on, `fog:request_state` answers a GM with `fog:updated` (the full grid) and everyone else with `fog:cells` (their revealed cell indices plus the grid dimensions). A `fog:cells` payload with an empty `revealedCells` means fog is on and nothing is revealed. While fog is off the handlers answer nothing and refuse `fog:operation`; a client that gets no reply draws no fog. A request from a socket that has not yet authenticated is dropped the same silent way, so a client sends `fog:request_state` only after `authenticated`, and again after a reconnect; the web client waits for that. Switching fog on for a map (`PUT /api/campaigns/:campaignId/maps/:id` with `fogEnabled: true`) pushes the map's fog to every member at once, `fog:updated` or `fog:cells` by role, so no client has to ask. The REST fog operation broadcasts through the same code as the socket one, so a reveal reaches the table the same way whichever path made it. A `reveal` or `hide` names at most 250,000 cells, the most grid squares any map has; `fog:operation` answers a longer one with `error` ("A fog operation can name at most 250,000 cells. Use reveal_all or hide_all for the whole map.") and stores nothing, and the REST route answers it with 400 and the same message. A message naming more than about 142,000 cells of six digits is past the longest message the server reads, so the web client sends a box over the whole map as `reveal_all` or `hide_all`, and any other box too long for one message as several `reveal` or `hide` operations, each one message. Fog is one cell per grid square, and a map with more than 250,000 squares (500 by 500, the largest a map can now be made) is too large for it; only a map stored before that limit can be. For such a map `fog:request_state` and `fog:operation` answer `error` with a message saying to make the map smaller, and nothing is sent or stored.

**What a player is sent of a creature under it.** Nothing, as of one the GM has hidden: a token whose one square under its centre is not revealed (`utils/tokenFog.ts`, the same file in the browser; any size counts by that one square) is in no map, order, move, effect, card, roll name or refusal a player or spectator is sent (`services/fogCover.ts`, asked by the filter every send goes through, and `seenBy` in `services/effects.ts` for what is told). A token the member controls and one of their own character are exempt. A player's character (the party's side by `utils/rules/effects/aura.ts` `sideOf`, a player's kind of token, no NPC's sheet unless a player controls it) stays in everyone's order, by name and with its open rolls: only its token is not sent, as for one out of sight in the dark. Where no player is sent a creature for the fog, the rules read it as hidden: by default its rolls and casts are the GMs' alone.

**A change of the fog brings its tokens with it.** For whom tokens come or go with a stroke, `fog:cells` carries `tokens: { appeared, gone }` beside the squares: the tokens as that member is sent them (one they hold may be among them, where it names its mount now or no more) and the ids to take off the page. One message a member, before anything that names a creature. A client that reads the squares alone misses the tokens. A stroke that changes no square sends the players nothing. `fogEnabled` switched, or an edit that moves the grid, sends `map.changed` first and the flag after it. A token's move over the edge sends `token:appeared` or `token:disappeared` to the members for whom it came or went, frame by frame in a drag; over REST, pushed or teleported, the map. What hangs on the token follows to those members: `initiative.state`, `areas:state` for an area that follows it, the hit points of its sheet. The web client asks for `effects.request_state` again whenever the tokens it holds change. "Leaves your reach" and the attack its card gives are judged where the creature stood, "enters your reach" where it ended.

**What a player may name under it.** Every event in which a player names a creature (`combat.request`, `effect.apply` and `effect.mark`, `effect.dispel`, `item.use`, `feature.heal`, `contest.start`, Help in `economy.use`, `token.push`, the `targetTokenId` of `check.roll`) treats one under the fog as one that is not there, with the same answer. The mover of an opportunity attack whose card they were offered is exempt too. The chat line of a push goes to the GM alone where a player is not sent the creature.

**Dynamic lighting** decides which tokens a player is *sent*. The rule lives in `utils/visibilityRule.ts`, shared byte for byte with the client: walls first (nothing outside a controlled token's line of sight is sent, lit or not), then the map's `globalIllumination` flag, then darkvision, the token's own square and light. Sight is judged from the centre of each of the player's tokens, and a token is seen when its centre is; both centres come from `utils/tokenCentre.ts`, shared byte for byte with the client too. A player's own tokens are always in their sight. A player who is sent none of their own tokens on a lit map is sent no other token there, and neither is a spectator, who controls none. Token moves apply the same plane and hidden-token rules as the map fetch before line of sight, so a player never receives on a move what opening the map would not have given them. The frames of a drag (`token.moved` from `token.move`) go, on a lit map, to the GM's sockets and to the players whose tokens can see each frame's position, with `token:disappeared` to a player at the frame that takes the token out of their sight and `token:appeared` at the frame that brings it into it; `token.move.end` then decides, per player, who is sent where it stopped. Any per-map flag change is broadcast as one `map:settings:updated` event carrying every flag, and the grid's look (`gridColor`, `gridOpacity`, `gridLineWidth`, `gridLinesHidden`, which the GM sets for everyone) with them; a grid look change sends nothing else. A change to `lightingEnabled` or `globalIllumination` on the map the campaign is showing also re-sends `map.changed` to every member with the map as they can now see it, the same event a map switch or a spirit-realm crossing sends, since those two flags decide which tokens a player is sent. So does a light, wall or door change on a lit map the campaign is showing, over the socket or the REST routes, to players only (the GM is sent every token already): one `map.changed` per map, 150 ms after the last change of a burst. A change that sends players no event (see **A locked door and a light that is off are the GM's** below) sends them no `map.changed` either: it changes nothing they can see, and the map arriving would tell them that something had just changed. Revealing or hiding one token with `spirit_layer.token.toggle` works the same way: `spirit_layer.token.toggled`, which carries the token, goes to the GM's own sockets only, and when the token is on the map the campaign is showing, every member then receives `map.changed` with the map as they may see it.

**A dead 5E character and the maximum (SRD 5.1).** A 5E character that is dead (exhaustion 6, or three death save failures at 0 hit points) is not healed: a player's positive `delta`, or `current` above where it stands, answers the acknowledgement `{ ok: false, error }` and one `error` event, `This character is dead: healing does not bring it back. The DM can revive it.`, and `character.hitdice.spend` with `heal: true` is refused with the same text before a die is spent or rolled. The GM's are carried out. Healing by an effect or a spell gives such a character 0. The `max` of `character.hp.updated` counts the effects in force, a Constitution raised by an item in use (the change of its modifier for each level) and, under the 2014 exhaustion rule, exhaustion 4, which halves it; `hp.maximum` in the sheet stays as stored. Current hit points above the maximum are held to it, and what that takes owes no concentration save.

**Resistance, immunity and vulnerability (5E).** `character.hp.update` with a negative `delta` also takes `damageType` (one of `acid`, `bludgeoning`, `cold`, `fire`, `force`, `lightning`, `necrotic`, `piercing`, `poison`, `psychic`, `radiant`, `slashing`, `thunder`; anything else answers `error` with `damageType must be one of …`) and `magical` (`true` or `false`, default false). The character's defenses against that type (its features, items and active effects, and the table's effects on it that are in force) then change the damage, after every other change and before a buffer pool, temporary hit points and hit points: resistance halves it (rounded down), vulnerability doubles it, immunity takes all, several of one kind count once, a resistance with a vulnerability halve it and then double it (7 is 6), and a `nonmagical` resistance does not hold against a `magical` hit. Damage with no `damageType` is never changed. `character.hp.updated` then also carries `defense` (`type`, `level` `resistance`, `immunity`, `vulnerability` or `both`, `applied`, `from`, `to`, `sources`); with the campaign's `automation.effects` on `manual` the damage goes in as sent and `applied` is false. `defense` is left out when an effect hidden from the players is among its sources. A typed turn hook of an effect meets the same defenses.

**Typed damage by hand (5E).** `character.hp.update` also takes `silvered` and `adamantine` (`true` or `false`): a stat block's or effect's "nonmagical" defense with that exception does not hold against them. `attack` false says that no attack deals the damage (a fall, a save): a stat block's defense "from nonmagical attacks" does not hold against it, while one against nonmagical damage (Stoneskin) does. `itemId` names the weapon from the Item Library, as the sender may see it in the campaign (a hidden campaign item only where a character of theirs links to it; otherwise `error` `Item not found`): it gives the damage type where no `damageType` is sent, and makes the hit magical (a magic bonus or a rarity), silvered or adamantine as its name and properties say, on top of the flags sent. `defense` also carries `line` ("Resisted: piercing ×½ (10 → 5)") and, where the defense held only against nonmagical damage, `nonmagical` (`{ except? }`).

In place of `delta`, `character.hp.update` takes `parts`: `[{ amount, type? }]`, one hit of up to four typed parts as `token.damage` below takes them (anything else, or a hit of 0, answers `error` with `parts must be 1 to 4 amounts of damage, each with a damage type or none`; beside `delta`, `current` or `damageType` it answers `parts takes the place of delta, current and damageType`). `magical`, `silvered`, `adamantine`, `attack`, `critical`, `itemId` and `attackerCharacterId` count for the whole hit, and a part without a `type` takes the item's. Each type meets the defenses on its own, rounded down on its own, and the hit points change once by the sum: one death save failure (two on a critical hit), one concentration save. `defense` then has `from` and `to` of the whole hit, the `sources` of every defense met, a `line` naming each changed type, and `type` and `level` of the first.

`token.damage` (GM only) is the same for a token without a sheet, whose hit points are its own: `{ mapId, tokenId, parts: [{ amount, type? }], itemId?, magical?, silvered?, adamantine?, attack? }`, one hit of up to four typed parts (a weapon and its riders; each type meets the defenses on its own, rounded down on its own, and the hit point change is one). A part without a `type` takes the item's. The token's stat block defenses and the table's effects on it change the damage, which takes temporary hit points first; with `automation.effects` on `manual` it goes in as sent and `applied` is false. A token bound to a character, or one with no hit points, is refused. Answered `{ ok: true, hp, amount, applied, defense: { parts, lines, unread } }`; `unread` is stat block defense text the rules could not read. The table is sent the map again and is told `token.damaged { tokenId, mapId, amount, applied, defense? }`: every GM with `defense`; a player or spectator only for a token the map sends them, and with `defense` (no `unread`) only where the campaign's `playersSeeDefenses` is on and no DM-only effect is among its sources.

**One long rest in 24 hours (5E).** The sheet keeps `longRest: { minutes, passed? }`, the campaign's time passed since its last long rest ended; the owner and the GM alone are sent it, and it goes once a day is over. `time.pass { rest: 'long' }` is answered `{ ok: false, anyway: true, error }` where a character finished one too recently and the rule `longRestLimit` is on, and goes on with `anyway: true`. A player's save that takes a second one stands, and the GMs are told by `effect.hook`.

**The DM's rest, offered to the players (5E).** `time.pass { rest }` is answered with `offered`, the number of cards sent: one for each of a player's living 5E characters, no NPC, whose token that player is sent on the map the table is on, or with none there for the one of them played last (changed last, passed time counted on a sheet left out), as `rest.offer { offerId, characterId, name, rest }` to who plays it (its owner, a stand-in) and nobody else. A character whose sheet took that rest in the half hour before, with no time passed since, gets none. The sheet takes the rest: `PUT /api/characters/:id` with `rest` and `restOffer`, refused with 410 once the card is closed (`REST_TAKEN` where its rest was saved already, also before a restart of the server, else `REST_NOT_OFFERED`); any save with that `rest` closes it. `rest.decline { offerId }` is "Not now". Either way the character's players are sent `rest.over { offerId, characterId }`, and a rest taken is said in the chat where every member reads the sheet. A newer rest takes an open card's place, `reactions.request_state` sends the open ones again, and one nobody answers is gone after four hours or a restart (`services/restOffers.ts`).

**The night watch (5E).** `time.pass { rest: 'long', watch, anyway? }` says who is awake in the night: `watch` is a list of turns of equal length (at most 8), each a list of character ids (at most 20, of those the rest is offered to); `[]` means that everybody sleeps, and one list that those are awake all night. Left out, the rest passes as above. With it each check on the table **Random encounters** has a minute of the night, rolled within its four hours, and its own line to the GMs (`effect.hook`), which says who is awake then. A check comes to something where its row gives creatures or has a text that does not begin with "No", "None", "Nothing" or "Quiet". Then the rest is broken off (`services/nightWatch.ts`): the GMs' date has moved up to that minute, no card is offered, and the answer is `{ ok: true, ended, night }` without `offered`.

`rest.night { night, canWatch }`, to the GMs alone, each time the night changes and on every `initiative.request_state`. `night` is `{ restMinutes, restedMinutes, brokenMinutes, by?, fought?, awake, asleep }`, with `by: { text, creatures?: [{ count, name }] }` for what broke the rest (the row of the encounter table and the creatures it rolled), `fought: true` once a fight has come since (until then `POST …/travel/night` puts those creatures on the map, docs/API_REFERENCE.md) and `{ characterId, name }` for each character, or `null` where no rest waits. `canWatch` is `[{ characterId, name, hidden? }]`, whom `watch` may name in a rest that begins now; `hidden: true` where the character's tokens on the table's map are kept from the players. It follows no token that moves: a page asks with `initiative.request_state` as it opens the choice. The night is stored and outlasts a restart.

While a broken night waits, its time is the GMs' alone and moves only their date (`calendar.updated` goes to them at once). Everything else that counts time (effects, areas, lights, potions, the hours since a sheet's long rest) stands still for everybody, and the others keep the date from before the rest, also in `GET /api/campaigns` and `GET /api/campaigns/:id`. `time.pass { minutes }` beside it waits in the same way, and its answer has `ended: 0`. All of it passes at once, and the date is sent to everybody, as a fight begins (before anybody is put to sleep), the night is over, or the GM sets a date or shows a creature on the group's current map. What began while the minutes waited loses none of them. `resume` alone releases nothing: broken off again the night is held as before, and at its end it passes as one.

A night that waits is over (`night: null`) once the GM ends it (`rest.wake { end: true }`), a day of travel is stored, the GM passes another rest, or a player's character takes a long rest from its sheet without a card (`restOffer` is an earlier night's) once the time is known to the players. Beginning another rest with a `watch` while one waits is answered `{ ok: false, anyway: true, error }` and goes on with `anyway: true`, so a request sent twice begins one night.

- The sleepers notice nothing, so `surprise.suggest` and `encounter.spotted` have them `surprised` (`unaware`). As a fight starts, those in it, or added to it, are put unconscious and prone by an effect **Asleep** (`effects.state`), which is the first the players are told of it. With `automation.effects` on `manual`, or for a sheet not every member reads, the GMs are told to set both by hand.
- `rest.wake { characterId?, tokenId? }` → `{ ok: true, woken, warning? }`, the ids of the characters. The GM wakes one, or without `characterId` all; with `end: true` beside no other field, outside a fight, the rest is given up too and `rest.night` has `night: null` (refused while another GM's `resume` is at work). `tokenId` is the creature that does it: within 5 feet, able to act, and in a fight it takes its action as `economy.use` does. A player always names one of theirs, and is answered `That creature is not asleep` of anyone without the effect. Damage wakes too, also as hit points typed or saved lower, and the end of the fight wakes all, also where its last combatant is deleted. So does time the GM lets pass outside a fight.
- `time.pass { rest: 'long', resume: true, watch? }` goes on with the rest for the minutes left of it and the checks not made yet, up to the next encounter or to its end, where the cards are offered. `brokenMinutes` counts the rounds of fights and the minutes let pass meanwhile. At 60 the rest is over and has to begin anew (SRD 5.1, Long Rest): the GMs are told, and `resume` is refused. Another rest takes the place of one that waits.

**The travel pace (5E).** The pace of a day of travel, as the day is stored (`POST /api/campaigns/:campaignId/travel/apply` or `/confirm`), or of a walk on a travel map is kept for the scene it leads to (`services/travelPace.ts`). `travel.pace { pace }`, to the GMs alone, each time it changes and again on `initiative.request_state`: `{ pace: 'fast' | 'normal' | 'slow', passivePerceptionModifier, canUseStealth }`, or `null`. It goes as the table opens a second scene with no travel since the one before, with a rest the GM passes, downtime among them, as a fight starts (surprise is judged before), with a voyage by ship, as the walk is taken back, and by `travel.pace.clear {}` (GM only) → `{ ok: true, cleared }`.

- Fast takes 5 from the passive Perception of the party's characters and the creatures players control, wherever the server reads it: `stealth.compare`, `surprise.suggest`, `encounter.spotted`, `trap.notice`, `trap.noticed`, `door.notice` and `door.noticed`, each with `Fast pace (-5)` in its `reasons`. Only where `automation.conditionsOnRolls` is `auto`, as for the scene's conditions.
- At a fast or a normal pace they do not sneak, unless `automation.standardActions` is `manual`. A total rolled is kept and does not count: the creature is seen and noticed as any other, `stealth.compare` has its `pace` beside the `total`, `surprise.suggest` names `Normal pace: no sneaking` in its `reasons`, and the GMs are told as it is rolled. Once the pace is cleared it counts.

**Saves of the scene.** `time.pass`, and a day of travel that lets its hours pass, count for each of the current map's `sceneConditions` with a `save` (a rest as long as the campaign's rest variant says). Where saves come due the GMs alone get one `effect.hook` `{ effect, text }` for each entry, without `tokenId`: its label, how many, the DC and ability, and the names of the players' creatures on the map. Nothing is rolled, the rounds of a fight do not count, and players get neither a line nor a map (`services/sceneSaves.ts`).

**Forms (Wild Shape, Polymorph).** A 5E character can take the shape of a creature from the Creature Library (the instance's or the campaign's own). `character.form.start { characterId, creatureId, source }` comes from the character's owner or the GM, a spell's from the GM alone; `source` is `{ kind: 'feature' }`, a use of the sheet's transforming feature (one whose mapping has a `transform` block: the SRD's Wild Shape, or an instance mapping, which can widen its limits), or `{ kind: 'spell', name, casterCharacterId? }` for Polymorph, True Polymorph, Shapechange or Animal Shapes (`casterCharacterId` may be left out). What a cast at the table turns starts with `{ cast: { eventId, tokenId }, creatureId }` in its place (**A cast that turns its target**, below). It is refused for a character already in a form, a creature outside the limits (its type, its challenge rating: by the feature's steps at the class level, or at most the target's level for a spell, and a speed the feature does not allow yet), and a feature with no use left; a feature start spends one use. Answered `{ ok: true, form, view, warning? }` or `{ ok: false, error }`, `warning` being what the turn did not allow where it was done all the same (`character.form.revert` answers `{ ok: true, warning? }` alike). The form is kept on the sheet as `hp.form` `{ creatureId, name, current, maximum, source, mind, effectId?, permanent?, looks }`, inside the hit points, so it goes wherever they go; a whole-sheet save keeps the stored one. Each token of the character takes the creature's picture and size (`looks` keeps the old ones). A row of the table's effects (`effect.form: true`) times it: the feature's hours (class level divided by its `hoursDivisor`) or the spell's hour, held by the caster's concentration for a spell, so `effects.state` shows the time left. `character.hp.update` and every other hit point change meet the form first: damage past temporary hit points takes the form's hit points, what goes past 0 reaches the character's own and the form ends; healing heals the form; a typed number sets the form's. A `character.hp.updated` that touched a form carries `hp.form { current, max }` beside the character's own; one without it did not change the form (the sheet's `hp.form` is the form). The form ends at 0 (`reason: 'zero'`), on `character.form.revert { characterId }` (`'revert'`; a feature's by the owner or the GM, a spell's by the GM or whoever runs its caster, as is `effect.end` on its row; never by the one it was cast on, `canRevert` of `character.form.view` says it), when its row runs out (`'duration'`, its rounds or `time.pass`), and when the row ends any other way (`'ended'`: the caster's concentration, End by hand, Dispel); a True Polymorph whose row ran its whole duration stays, `permanent`, until a revert. As it ends the tokens look as before, the order's pictures with them, and `character.form.ended { characterId, name, reason }` is sent; a start is sent as `character.form.started { characterId, name, source }` (`permanent: true` when a True Polymorph becomes lasting). Both, and the hit points a form's end sends, go only to those who may read the character's hit points (services/sheetHp.ts `emitToSheetHpReaders`), so an NPC's form reaches no one its sheet is kept from; one who reads its hit points but not the sheet whole (a token shown with them) is sent only `{ characterId }` (and `permanent`), never the form's name, its source or the reason. `character.form.view { characterId }` answers whoever may read the sheet whole (services/sheetHp.ts `sheetReadRule`; anyone else `Character not found`) `{ ok: true, form, view, remainingRounds }`: `view` is the values in the form (abilities, each `from` the form or the character's own: Strength, Dexterity and Constitution are the form's, Intelligence, Wisdom and Charisma the character's own for a feature and the form's for a spell; Armor Class; speeds; actions; saves and skills, a feature keeping the character's proficiencies where they give more), and the character's tokens move at the form's speeds. `character.form.options { characterId }` answers the character's owner and the GM (anyone else `Character not found`) `{ ok: true, options, limit }`: the creatures the transforming feature allows now, by challenge and then name, one per name as the library lists them, each `{ id, name, challengeRating, creatureType, speed }` and no more. The campaign's own creatures are listed for the GM only, and a player who starts a form with one, by a feature or a spell, is answered `Creature not found`, as for an id that is not there. A start by a feature is refused at 0 hit points and while a condition incapacitates the character, and such a form ends by itself (`'ended'`) as the character falls unconscious; a spell's does not.

**A cast that turns its target.** A `combat.request` with Polymorph, True Polymorph, Shapechange or Animal Shapes (rules/transform.ts `SRD_TRANSFORM_SPELLS`; the last two as an `effect` request) is an event like any other; for the first two a shapechanger and a creature at 0 hit points are left out (`leftOut: 'shapechanger' | 'zeroHp'`, for the GMs). Each target it takes hold of gets the consequence `effect` of the spell's name, `proposed` in every `effects` mode. Once applied, the event carries `awaitsForm`, the token ids whose new form is still to be chosen: to the GMs, and to the actor's controller for tokens they are sent. For these `character.form.options { cast: { eventId, tokenId } }` answers the creatures to choose from (`limit` with `maxCr` only to who reads the target's sheet whole or, for one with only a stat block, controls its token) and `character.form.start { cast, creatureId }` turns the target, answered `{ ok: true }`: the form's row is held by the caster's concentration (a sheet's or a stat block's), the consequence becomes `applied` and the event is sent again. Everyone else, a wrong id and a cast already chosen get `That form is not yours to choose`; a cast whose concentration is over or that was made again `The spell has ended`, and it waits no more. Such events are sent again on `reactions.request_state` for an hour. A creature with a stat block and no sheet takes the form on its token: stat block, hit points, size, senses and picture are the form's, what it was is kept in the token's `turned` (the GMs' alone, `PLAYER_TOKEN_FIELDS`) and comes back when the row ends or the form's hit points reach 0, the damage left over going on. A target with neither gets none: the GMs get an `effect.hook` that says so (services/castForms.ts).

**Spell riders.** An effect whose rider holds only against one creature (Hunter's Mark) carries it as `effect.markTargetId`. `effect.apply` sets it from `markTarget` (`{ characterId }` or `{ tokenId }`, a creature the sender may target; a token bound to a character is the character), and ignores a `markTargetId` sent in the effect; an effect with no such rider refuses a `markTarget`. `effect.mark { id, target }` moves it, from whoever may end the effect, onto a creature they may name, answered `{ ok: true, markTargetId }`. `effects.state` sends a player the mark only where the marked creature is one they are sent. `markFree: true` beside an effect, for the GMs and the player whose character it comes from, says that it names nobody now (its creature fell) and may be put on another with `effect.mark`; `marked: true`, that it names one the player is not sent. Dice and a critical range against the named creature stay out of a roll that a player reads who is not sent that creature, and the GMs are told (`effect.hook`).

**What a failed save leaves for long (5E, services/spellResults.ts).** Feeblemind on a character is a lasting change of its sheet: `change: { kind: 'spell', spell: 'feeblemind', dc }` (`dc` null: not known), its entry with `lasting.spell: { key, dc, minutes }`. Both scores are 1, it casts nothing and uses no magic of items, and every 30 days that pass (`time.pass`) its save is rolled by `automation.effects`. A creature without a sheet has the spell as an effect. Contagion and Geas are effects: a hook's `save` with `tally: 3` counts the saves in the effect's `tallied: { passed, failed }` (sent with the hooks, to the GM alone), three successes end it, three failures end the saves. `effect.defied { id }`, from the GM: a creature acted against its geas. Answered `{ ok: true, damage, applied }`, the 5d10 psychic damage dealt at once (`applied` false: by hand, and always with `effects` on manual), and refused for the 24 hours after. Greater Restoration, Remove Curse, Lesser Restoration, Heal and Wish end those the SRD says they end, through `character.lasting.offer` as below: `changes` then also holds effects, by their row's id.

**Another plane (5E, services/planes.ts).** An effect with the modifier `{ kind: 'knack', does: 'ethereal' }` (Etherealness) puts its creature's tokens on the spirit layer while it lasts, a hook with the action `{ blink: 'away' | 'back' }` (Blink) from the end of one turn to the start of the next, or the fight's end, by `automation.effects`. Meanwhile it is in none of the map's zones. Each member gets `map.changed`, `initiative.state` and `effects.state` as they may see them then. The stored token carries `away: { by, sees, from }` (the effect's id, squares it sees of the world it left, where it left it), which the GM alone is sent. A player whose token is away is also sent the tokens of the ordinary plane within `sees` squares. A `combat.request` from one plane to the other is refused; the GM's answer has `anyway: true`.

**A zone without magic (5E, services/antimagic.ts).** An area cast from Antimagic Field, or labelled so by a GM, puts a zone row with `{ kind: 'knack', does: 'noMagic' }` on each creature in it, its caster too. Who reads the effects then leaves out the creature's spell effects and magic items (rules/effects/antimagic.ts, the same file on both sides); nothing stored changes. Conditions a spell gave are held back in the effect's `suspended`, its turn hooks do not run, and its clock does. A `combat.request` with a spell from or into it is refused or warned as a cast without a voice is. A summoned creature in it is hidden (`away.hid` on the stored token) until the field is gone from its place. `antimagic.list {}`, from the GM: `{ ok: true, fields: [{ areaId, mapId, label, paused, creatures: [{ tokenId, name, characterId, effects: [{ id, name }], items, gone, away?, byHand }] }] }`; `antimagic.state` brings `{ fields }` to the GMs when it changes. `paused` is false with `automation.effects` on manual: nothing pauses, and the list is what would. `away`: it is on another plane over the field, so not in it. `byHand`: what the app cannot pause (a form, a control handed over, a size).

**Lasting changes on a character.** A drain, a curse or a boon the DM gives a 5E character (services/lastingChanges.ts). It is an entry of the sheet's own `activeEffects` with `lasting: { ends, givenAt, daily? }`, not an `ActiveEffect` row, so it goes with the sheet into a copy, an export and an import, and out of the campaign. `character.lasting.give { characterId, change, source, ends }`: `change` is `{ kind: 'hpMax', reduceBy }` (1 to 999), `{ kind: 'score', ability, reduceBy }` (1 to 30) or `{ kind: 'score', ability, setTo }` (0 to 30), `{ kind: 'damage', level, damage }` (`resistance` or `immunity` to a damage type), `{ kind: 'condition', immuneTo }` or `{ kind: 'curse', name, daily? }` (it changes no number by itself; `daily`, dice such as `3d6`, is what the maximum loses for each 24 hours the GM lets pass); `source` is free text ("Vampire bite"); `ends` is `shortRest` (a long one ends it too), `longRest`, `greaterRestoration`, `removeCurse` or `manual`. Answered `{ ok: true, id, hp, dies }`. Every give but that of a curse the character bears already is a new entry, the same source twice included: two drains add up, so a page that sends it waits for the answer before it lets the button be pressed again. `character.lasting.end { characterId, id?, ids?, by?, eventId? }`: `id` ends that one whatever ends it; `by` (`greaterRestoration` or `removeCurse`) ends what that spell can end (both a curse, Greater Restoration also a lowered ability score or hit point maximum, each what is marked for it), of the `ids` given where there are any. `eventId` answers that cast's offer, once: a later answer to it does nothing and is told the first's (`repeated: true`), and an empty `ids` skips it. Answered `{ ok: true, ended, hp }`, `ended` the ids. After a cast of one of the two at a character that bears such changes, the GM's sockets get `character.lasting.offer { characterId, eventId, name, by, changes: [{ id, ids, name, source, kind, ability?, amount? }] }`, each change one choice (the reductions of one ability score together); with `automation.effects` `auto` a single choice is ended at once where the caster is a GM. Whenever changes end or an offer is answered, the GM's sockets get `character.lasting.closed { characterId, ids, eventId? }`. An ending that changes no number of the sheet sends no `character.hp.updated`. Both are the GM's alone, and send the sheet as `character.updated` and `character.hp.updated { characterId, hp }`, whose `max` is the lowered maximum; the stored `hp.maximum` never changes. Current hit points are capped at the lowered maximum on every change and every save. Where the maximum falls to 0 the GM's sockets alone are sent `effect.hook { effect, text }`: the character dies, which the GM carries out. A rest ends those that end with it: the GM's `time.pass { rest }` on every character of the campaign (with `automation.effectClock` `manual` it ends and lowers nothing, and the GM is told what it would), and a save of the sheet that says `rest: 'short'` or `'long'` (`PUT /api/characters/:id`) on that one, where the sheet sent leaves them out. Any other save by anyone but the GM keeps them as stored; the owner of a character in no campaign may take one off.

**A feature's state.** A feature's effect may name a state (`state: { key, duration, ends? }`, `duration` being `{ rounds }` or `{ until: 'short' | 'long' }`, `ends` a list of `unconscious`), and a modifier may wait for one with `when: ['state:<key>']` (rules/effects/states.ts). It is switched on with `effect.apply` on the holder, by the rules of that event: the effect carries `inState: { key, ends? }` and the state's duration, and `switchableStates(sheet)` gives it ready to send. The clock, a rest or `effect.end` ends it. The state `rage` is on while the sheet's active effects list a Rage. At the end of a raging character's turn with no attack and no damage since its last one, the rage ends by itself only where the turn is known to be idle (services/idleTurn.ts): `automation.effectClock` is `auto`, standard actions are counted, damage is not by hand, dice are rolled in the app, the server has rolled an attack of this creature in this fight, nothing of it in this fight was typed in or marked with `economy.set` and no client of its player said `dice: 'hand'`, and the player ended the turn or, by `initiative.next`, the turn shows an action or bonus action spent on something else (any standard action of `economy.use`, a cast). Else the GMs and the owner are sent an `effect.hook` with `ends`, the id of the effect for `effect.end`; `sheet:rage` is the rage the sheet keeps by hand, ended with `effect.end { id: 'sheet:rage', characterId }` by its player or the GM. `dice` is an optional field of `effect.apply` (with a feature's state), `economy.use` and `initiative.endTurn`, read from a player alone and sent to nobody; `'screen'` proves nothing.

**Dispel Magic.** `effect.dispel { id, slotLevel, casterCharacterId?, spellLevel?, checkBonus?, slotSpent? }` ends one spell effect in force (services/effectDispel.ts). `slotLevel` is 3 to 9. A spell whose level (the effect's `spellLevel`, set from the slot it was cast with, else `spellLevel` sent) is at most the slot's ends at once; a higher one takes an ability check with the caster's spellcasting ability, DC 10 + its level, rolled on the server from the caster's sheet and posted as a roll (secret for a hidden effect). The DC goes to the GM alone, as a system line; the roll names none. The GM may leave the caster out and send `checkBonus`; a player casts only from a character they own, on an effect they are sent. A feature's or an area's effect is refused. `slotSpent: true` says the caster's sheet already spent the slot (Dispel Magic cast from its spell list): nothing more is spent. Answered `{ ok: true, ended, check?: { total, bonus, dc? } }` (`dc` for the GM and for a player `effects.state` tells the effect's level) or `{ ok: false, error }`; the row ends as `effect.end` ends one (its conditions, control and end hook).


**Campaign scores.** `scores.changed { campaignId }` goes to a player whose scores the DM saved, and to the GMs; it carries no number, and each reads them again (`GET /api/campaigns/:campaignId/scores`).

**The DM asks for a check (SRD 5.1, Using Ability Scores).** `check.request { targets, check, dc?, showDc? }` (DM only) asks up to 20 creatures for one roll each. `targets` are as `effect.apply`'s; a character named twice, or by its sheet and its token, is asked once. `check` is `{ kind: 'ability', ability }`, `{ kind: 'skill', skill, ability? }` (`ability` in place of the skill's own: Strength (Intimidation)), `{ kind: 'tool', tool, ability? }` (the sheet's proficiency with that tool counts; `ability` may be left out for thieves' tools alone, which go with Dexterity; the answer carries a `warning` naming who has no such tool in the inventory) or `{ kind: 'save', ability }`. `sight: true` on any but a saving throw says that the check needs sight: where `automation.conditionsOnRolls` is `auto` a blinded creature fails it with no roll (`total` null, `success` false, `automatic` true); where it is `suggest`, or only the DM knows of the blindness, it is rolled and the DMs are told with `effect.hook`. The GMs are sent the whole request as `check.state { requestId, check, label, dc, showDc, status, creatures, successes, missing, unasked, verdict, purpose?, text? }` at every change (`unasked`: those of `missing` whose prompt no player has been sent, so the DM's to roll), with `status` `open`, `done`, `closed` or `withdrawn`. Each creature's player (its sheet's owner, and who controls the token named) is sent `check.prompt { requestId, creatureId, characterId, tokenId, name, check, label, text?, dc? }`, one a creature and nothing of the others asked; `tokenId` is null for a token that player is not sent. `check.answer { requestId, creatureId, face?, mode?, bonus? }`, by that player or the DM, is one roll on the server; `face` is a d20 rolled at the table, only where the campaign's `automation.dice` is `table`; `bonus` is the DM's, for a creature whose bonus cannot be read. A second answer is refused. The campaign's optional check rules apply here: `rules.skillOtherAbility: false` refuses a skill asked with another ability; `rules.proficiencyDie` rolls a sheet's proficiency bonus as a die; `rules.autoSuccess` passes an ability or skill check whose DC is low for the creature, with `total` null and `automatic` true where `showDc` is on, and otherwise with the dice rolled, `success` true and `byRule` true on the result the GMs are sent. Answered `{ ok: true, creatureId, total, rollId?, success? }`; the creature's players are sent `check.answered` with the same but the `rollId`. `total` is null, and `automatic` true, where a condition decides a save, or a check that needs sight, without a roll. The request ends when all have rolled, or with `check.close { requestId, withdraw? }` (DM only). With a DC, an ability or skill check has a verdict then: `success` where at least half of those asked succeeded, whoever has not rolled being no success. Players are told the DC and their own `success` only with `showDc`, and never the verdict, which is the DM's to announce. `check.over { requestId, withdrawn? }` goes to a player as soon as their own creatures have all answered, or when the DM ends the request before that. A player whose creature's token was hidden after the prompt is sent `check.answered` without a result when the DM rolls for it. A condition only the DM knows of (`hiddenConditions`) does not count in a check or save a player reads, also when the DM rolls it. Open requests are kept in memory for 30 minutes, at most 20 a campaign, and sent again on `reactions.request_state`; a server restart loses them.

**What an asked check is for (5E).** `check.request` takes `purpose`, which only the DMs are ever sent, in `check.state`. It brings what the total is compared with, so the request names no `dc`; a saving throw takes none. What came of it is each creature's `outcome` in `check.state`, and in words an `effect.hook { effect, text, tokenId?, outcome }` to the DMs. Nothing found is shown by itself. `showDc` is refused for all but `disarm`, as it would say that there is something to find. Such a request has no `verdict`.

| `purpose` | Compared with | `outcome` |
|---|---|---|
| `{ kind: 'trap', areaId }` | the trap's `detectDc` | `{ kind, found: true, areaId, mapId, name }`, shown with `trap.state { areaId, hidden: false }`; or `{ kind, found: false }` |
| `{ kind: 'secretDoor', mapId, wallId }` | the door's `findDc` | `{ kind, found: true, mapId, wallId }`, shown with `wall:update`, the door without `secret`; or `{ kind, found: false }` |
| `{ kind: 'hidden', tokenId? }` | the Stealth total the creature keeps (`stealth.roll`), or without `tokenId` that of everyone not of the searcher's own side, a neutral creature too; the totals and the map are those of the moment the DM asks; a tie finds nothing | `{ kind, found, creatures: [{ tokenId, name, stealth, found, light? }] }`; `light` is `dim`, `dark` or `blocked` as the searcher sees the place, and changes nothing |
| `{ kind: 'contest', against, check }` | the total of `against` (a target as in `targets`) with its own `check` | `{ kind, result: 'won' \| 'lost' \| 'tie', against: { creatureId, name, total } }`, once both have rolled; a tie changes nothing |
| `{ kind: 'disarm', areaId, setsOff? }` | the trap's `disableDc`, by one creature with thieves' tools, or with Arcana for a magic trap | `{ kind, success, applied, areaId, setOff?, disarm?, problem? }` |

The other side of a contest stands among `creatures` with `against: true` and its own `check` and `label`, and its player is asked like any other. By `automation.standardActions`: `auto` rolls that side by itself where no player has it, and disarms the trap (or with `setsOff` sets it off at the creature on a failure); `suggest` and `manual` leave the roll to the DM and the trap as it is, `applied` is false, and `disarm` is the body `trap.disarm` takes, its `requestId` that of the check. Such a request stays with the server for 30 minutes and is sent again on `reactions.request_state` with `status` `done`, until `trap.disarm` is sent with that id (the DMs then get `check.state` with `applied` true) or `check.close` puts it away.

**Help and given dice on an asked check (5E).** `helped: true` on a target is the DM's word that another helps it: advantage on that check, whatever `automation.conditionsOnRolls` says, and `helped: true` on its `check.prompt`. `check.answer` takes `die: { index, die, from, featureName }`, a die of the character's `grantedDice` (Guidance, Resistance, Bardic Inspiration): it is rolled into the total, which decides, and is then off the sheet. With `typed` the total holds it already, and it is only taken off. A die for another kind of roll is refused, and the check can still be answered. Where no dice are rolled the die stays.

**Diseases, poisons and madness (SRD 5.1).** The DM puts one on creatures with `affliction.apply { affliction, targets, hidden?, incubating?, failedByFive?, roll? }`. `affliction` is `cackle-fever`, `sewer-plague`, `sight-rot`, a sample poison (`assassins-blood`, `burnt-othur-fumes`, `crawler-mucus`, `drow-poison`, `essence-of-ether`, `malice`, `midnight-tears`, `oil-of-taggit`, `pale-tincture`, `purple-worm-poison`, `serpent-venom`, `torpor`, `truth-serum`, `wyvern-poison`) or `madness-short`, `madness-long`, `madness-indefinite`; `targets` are as `effect.apply`'s (up to 20). Applying a poison means the creature failed its save. A disease and Midnight Tears are hidden unless `hidden: false`; the rest are shown unless `hidden: true`. `incubating` holds a disease back until its first `affliction.advance`, `failedByFive` adds drow poison's unconsciousness, and `roll` is a madness d100 rolled at the table. Answered `{ ok: true, targets: [{ target, id?, immune?, text }] }`: `id` is the effect row (none where nothing lasts or the creature is immune), and `text` is what the DM applies by hand. Immunity to disease, to being poisoned or to poison damage counts, a petrified creature is immune to both, and a gnome to Cackle Fever. Each is a row of the effects above, so `effects.state`, `effect.end` and `effect.hide` work on it; its state is in `effect.source.id`, which players are not sent. `affliction.advance { id, result?, d6?, ointment? }` (DM only) takes one step: a disease after a long rest, or a poison after its repeated save (Burnt Othur Fumes, Crawler Mucus, Pale Tincture). Without `result` the server rolls the save, secret for a hidden row. The row ends and, unless the creature recovered, a new one with a new id takes its place, in one transaction. Sight Rot cured once it has blinded answers `recovered: true` with the id of a row that keeps the creature blinded until the DM ends it. Answered `{ ok: true, recovered, id?, save?, text }`. Nothing advances by itself. As time passes the DMs alone get one `effect.hook { effect: 'Save due', text, characterId | tokenId, saves }` for each creature with a save due: a disease's after `time.pass { rest: 'long' }` (Cackle Fever, Sewer Plague), a poison's for every 24 hours passed (Pale Tincture). `saves` is a list of `{ effectId, affliction, name, ability, dc, count, hidden }`: `effectId` is the `id` of `affliction.advance`, `count` how many came due (each `affliction.advance` answers the next `id`), `hidden` that the players do not know of it. One that incubates, asks for no save or is suspended by petrification is not named.

**Falls (SRD 5.1).** A flyer in the fight that is prone, has no speed left or cannot act falls, unless it hovers or magic holds it, and its riders with it; any other fall the DM begins. `services/landing.ts` takes the token down, deals 1d6 bludgeoning damage per 10 feet (at most 20d6) through the usual paths and puts Prone on a creature that took any. By `automation.effects`: `auto` does it, `suggest` tells the GMs (`effect.hook`, `effect: 'Falling'`) with `fall: { id, expression, types? }`, `manual` tells them without `fall`, as every setting does in any game system but 5E. `types`: the campaign rolls its dice at the table and a player plays the creature, so the total is asked for, in `auto` too. Before the damage, in a fight and unless `automation.reactions` is `manual`, a reaction card (`reaction.offer`, kind `event`) asks whoever can answer: Slow Fall, Feather Fall. The DM's `token.fall` (DM only) is one of `{ fallId, typed? }`, which lands a fall and closes its cards as Skip, `{ mapId, tokenId, feet?, typed? }`, a fall by hand (of the token's height without `feet`), and `{ undo }`, which takes back a fall that is over, named by the GMs' line `fall: { undo }`: the creature is up again, on its mount if it rode one, with all the landing changed put back as `combat.undo` does it; a rider that is no longer where its mount is stays off it, and the line says so. What somebody changed since stays; the GMs' line says so and names the fall again, and a second `{ undo }` takes that back too. It works for a day, after a restart as well. `typed` is `{ total }`, what the dice showed together. Answered `{ ok: true, fallId, waits?, taken?, prone? }`; `waits`: a reaction is asked first.

**Mounted combat (SRD 5.1).** `services/riding.ts`. In a running fight, on the rider's own turn and while the feet are counted, a token update with `mountedOn` costs half the walking speed, once a turn, for a mount within 5 feet (a player's is refused otherwise, the GM's never); `economy.rode` `{ feet, from, at, to }` says so to the GM and the token's player (`from` is the GM's alone), and `economy.set { tokenId, patch: { undo: { ride: true } } }` takes it back while the rider stands where that left it. The rider's `mountActs` says how the mount acts. `withRider`: it stands right before its rider in the order with the same initiative, joins the order where it is not in it, its own turn passes by itself and no state is sent for it, and a move of either on the rider's turn is counted on the mount's own economy. A player may take only `dash`, `disengage`, `dodge` and `standUp` with it; the GM gets a `warning`. `alone`: it keeps its place and its turn. Left out it is `alone` for a creature with a sheet or an Intelligence of 6 or more. A player may send `mountActs` only for a mount they control (403 otherwise). Who gets off stands where the players see room; a creature some of them are not sent takes no place, and the GMs are told of it. A mount and its riders are at one height; a player who controls only the rider changes it for a mount the rider leads, at the cost of a move (403 for one that acts alone). In any other game system a mount is two tokens that move together, each at its own height, and nothing of this applies.

Staying mounted (`services/unseating.ts`) goes by `automation.effects`. A `token.push` of a mount carries its riders and asks each for a DC 10 Dexterity save, as a combat event with `feature.name` `Stay mounted`; so does Prone on a rider in a fight. A failure brings the rider down within 5 feet, prone. Prone on a mount, or 0 hit points, asks its riders with a reaction card (kind `event`) whether they land on their feet. On `suggest` the GMs are told (`effect.hook`, `effect: 'Mount'`) with `ride: { id }`, on `manual` without it; every rider that came off is told of with `ride: { undo }`. The DM's `token.unseat` (DM only) is one of `{ id }`, `{ mapId, tokenId, prone?, save? }` (by hand: prone unless `prone` is false; `save` asks for the save instead) and `{ undo }`. Answered `{ ok: true, undo? }`.

A mount that leaves a reach provokes for its riders too: the card's `options` are `attack` (the mount) and `attack>` with the token id of each rider the reactor is sent. The attack asked for after `use` is then the one on that creature. A hidden mount is named to no player in any of this.

**Suffocating (SRD 5.1).** The DM marks the creature on a token as out of breath with `breath.out { tokenId }` (DM only). Answered `{ ok: true, id, hidden, constitutionModifier, rounds, holdBreathSeconds }`: `rounds` is what it survives (its Constitution modifier, at least 1), `holdBreathSeconds` how long it could have held its breath before, which nothing counts. Refused for a creature marked already and for one with no Constitution to read. The mark is a row of the effects above, `Out of breath`, on the creature's own clock with one turn more than `rounds`, as it drops at the start of the turn after them. It is shown only on a character whose sheet every member reads and whose token is not hidden; any other row is hidden, as its rounds tell the Constitution. At each of the creature's turns `effect.hook` says what is left, to the DM and, for a shown row, the character's owner. When the rounds are over, `automation.effects` `auto` takes the creature to 0 hit points as damage does (a character then makes death saves), `suggest` asks the DM to, and `manual` says it, as `auto` does with `automation.effectClock` `manual`. `effect.end`, the DM's alone here, ends it with nothing after; time passed outside a fight only says that the rounds are over.

**A stat block creature in combat (5E).** A token with a stat block and no character keeps its combat state as `creatureState`, which no player is ever sent: spent recharge entries, legendary actions spent this round, the DM's legendary action count, Legendary Resistance used, spell slots and uses a day spent, the damage types it took since its turn began (recorded by `token.damage`), and what it concentrates on (**A creature's concentration** below). `token.creature.get { mapId, tokenId }` (GM only) is answered `{ ok: true, creature, inLair }` (`inLair`: the DM has marked it as in its lair in the fight now, see Lairs below): its recharge entries and whether each is ready, its legendary actions with their costs and what is left, Legendary Resistance, its turn-start heals, its Multiattack as an ordered list `{ steps: [{ kind, count, label, action }], complete, text }`, its lair, and its spellcasting: `spellcasting: [{ trait, innate, ability, saveDc, attackBonus, casterLevel, atWill: [{ name, note?, beforeCombat? }], levels: [{ level, slots: { max, used, left } | null, spells }], perDay: [{ name, note?, max, used, left }], dailyKey? }]` (level 0 is cantrips, with no slots; a number the text does not give is null) and `spellsUnread: string[]`, the traits not read with the part that was not. `token.creature.update { mapId, tokenId, recharge?: { key, ready }, legendary?: { spend } | { used }, legendaryMax?, resistance?: { spend: true } | { used }, slot?: { level, step: 1 | -1 } | { level, used }, spell?: { key, step: 1 | -1 } | { key, used }, clearDamage?, concentration? }` (GM only) changes it by hand, answered `{ ok: true, creature }` or `{ ok: false, error }`; a legendary action is refused on the creature's own turn, while it is incapacitated, or while it is surprised. At the start of its turn a spent "Recharge X–Y" entry is rolled for (a secret 1d6 of the campaign owner's), its legendary actions come back, and a "regains N hit points at the start of its turn" trait runs as a turn hook; a rest passed with `time.pass` brings back what recharges after it, and a long one the spell slots and uses a day. Nothing is cast from here: the counts are the DM's to keep. Each change is sent to the GM alone as `token.creature.state { mapId, tokenId, creature }`, and what a trait does as `effect.hook` to the GM alone.

**Combat events (5E, server side).** `combat.request` (players and the GM; spectators are refused) asks the server to resolve an attack (`{ kind: 'attack', mapId, actorTokenId, targetTokenId, roll: { expression, settled?, own? }, damage?: { expression, parts?, weapon? }, traits?, cover?, autoCrit?, knockOut?, weaponAttack?: { range?, properties?, ability? }, spell?, groupId?, breakdown?, secret? }`; `weaponAttack` with a `range` (up to 10 ft is melee) and `damage.weapon`, and no `spell`, lets a critical hit roll the attacker's extra weapon dice, Brutal Critical and Savage Attacks) or saves (`{ kind: 'save', mapId, actorTokenId | null, targetTokenIds, area?, ability, abilities?, dc?, damage?, onSuccess?, action?: { name }, spell?, secret? }`; `abilities`, two to six with `ability` among them, lets each target save with any of them); the shapes are `utils/rules/effects/combatEvent.ts` and `validators/combatEvent.ts`. A player acts only with a token they control, names only tokens they are sent and that the map's manual fog leaves on their screen, their own ones always (any other id is refused as `Token not found`, as one that does not exist), and may not set `dc` or `onSuccess`: their DC is their sheet's spell save DC. A save's `area` (shape, anchor, size) adds every token whose centre is inside it, hidden ones too. As it goes off, `combat.area { eventId, area, spell?, feature?, secret }` goes once to every member who may see its caster (an area without a caster: to who is sent the event; the GMs' copy names the caster's token, `actorTokenId`), the same whatever the area held, for the burst on their map. `area` is on `combat.event` while the shape stands, for its outline: until the event is `applied`, or `resolved` where it deals no damage; never while the cast is only announced, nor after it was countered or taken back (`economy.undo`), nor longer than ten minutes. A member who had it and is no more sent the event gets their own last copy once more, without `area`. In all of this a creature under the map's manual fog counts as one a member is not sent, except their own. A reload sends the event again, never the moment. The server rolls through the dice service (the rolls carry `combatEventId`), reads each target's Armor Class and defenses itself and answers `{ ok: true, eventId, groupId }`, the same whatever the area held. A save of a creature a player controls waits: its player and the GMs get `combat.save.prompt { eventId, tokenId, mapId, name, ability, abilities?, dc, by, spell, action?, dice? }` (again on `reactions.request_state`; `dice`, by ability as `+1d6`, holds only what a state of the creature adds against the very one that asks, on top of the dice of its sheet and its other effects, and is left out where none counts or its player is not sent who asks; `action`, the creature action that asks, and the event's `action: { name }` reach a player only where they are told who asks), and the player or a GM answers `combat.save { eventId, tokenId, choice: 'roll' | 'face' | 'typed' | 'fail', face?, total?, natural?, ability? }` (`face`: a d20 rolled at the table, 1 to 20; `typed`: the whole `total` rolled there, a whole number from -20 to 99, with `natural` 1 or 20 where the player says the d20 showed it; it counts as a roll of that total, a condition that fails the save still fails it, and the log says `typed`; both are refused unless `automation.dice` is `table`; `ability`: the pick where the save offers `abilities`, refused unless offered; without one, and on every save the server rolls, the best bonus). The target keeps the ability it saved with (`ability`, sent where its roll is). The GM's `combat.resolve { eventId }` rolls every save still waiting; once all are in the event is `resolved`. `automation.attackDamage` `manual` rolls no damage; `automation.effects` decides applying it: `auto` at once, otherwise the GM's `combat.apply { eventId }`; an event whose actor a player controls always waits for `combat.apply`, so a player never lowers a creature's hit points alone. Each target's part lands once, stored together with the event: a second `combat.apply` answers `That event is applied already`, and where a part could not be stored the event stays `resolved`, the answer is `Not all of it could be applied. Apply it again for the rest.` and the next `combat.apply` does only what is missing (a target whose outcome the server could not decide is never applied: the GM's call). A spell's effect lands on who fails its save, or is hit by a spell attack, unless `automation.effects` is `manual`: the server proposes it to each such target not killed by the same event (a `condition` consequence per condition the creature can have, or one `effect` where the spell gives none; none to a creature immune to all of them), and puts it on in one call as the GM, never pending, when the event is applied (at once under `auto` for the GM's own event; a player's event and `suggest` wait for `combat.apply`; a hit a reaction turned into a miss gets none). Only effects that harm their target (the caster's own bead or weapon, the GM-judged Heat Metal and Dominate spells and spells of variants stay with the Apply effect dialog), and none where the caster's player stopped concentrating while the event waited, the spell was cast again since, or the target's damage did not go on (it stays `proposed`). The row's repeat saves use the event's own DC. A reaction card still open when the reactor's own turn has begun is late: `reaction.resolve` `use` spends the slot and counts for that attack only (no reaction marked, no effect row), and a reaction marked used by hand (`economy.set`) closes the creature's cards that are not late. A roll of the event stored as secret (`roll`, `targets[].roll`) carries `secret: true` in the GM's copy only. A player is sent `consequences` (`condition` / `effect`, `status`, never `effectId`) only once `applied`, only for a target they are sent, and no field where there is nothing to send; `hooks` and the DC never reach `effects.state`. A passed save does what the GM's `onSuccess` says, else the spell row's `saveEffect` (by `spell.id`, else by name; only rows the campaign's library lists), else half. A target in a form meets 0 hit points only once the form's are gone, and is attacked against the form's Armor Class, saves with the form's bonus and takes damage after the form's defenses (the table's effects and the sheet's own active effects counted, its features only in a Wild Shape, the sheet's armor and items never; the GM's call where the form's creature is gone from the library). A save needs a DC (the GM's, else the actor's spell save DC), and an attack whose roll cannot be made is refused. Each change goes out as `combat.event`, every member's copy filtered by `services/combatEventView.ts` (`projectCombatEvent`): players never get another creature's Armor Class or DC unless the campaign's `playersSeeTargetNumbers` is on (their own cast's DC always; that of their own save, here and in `combat.save.prompt`, only with the switch), defenses only under `playersSeeDefenses` or on a player's character (a sheet every member reads whole, as `character.hp.updated` tells its defenses to all), never where a GM-only effect is among their sources, damage and healing amounts and `down` / `killed` only once the event is `applied` and only where they may read that creature's hit points (a player's character's: every member; damage then without what it took of hit points above the maximum they are sent, while the creature is not at 0: `targets[].damage.told`, sent to GMs alone, is that number where it differs), a creature they are not sent left out (masked for the attacker who rolled, unless the area added it), and an event none of whose targets reach them not at all, so an area holding only creatures they are not sent answers its caster as an empty one does. Its rolls go only to who is sent the event, and a target's save roll only to who is sent that target and may read its roll (a PC's: everyone; an NPC sheet's: who reads that sheet whole; a plain creature's: its controller; the GM always), live and in the dice history; the others get the outcome only.

**Darts that hit by themselves (5E).** For a spell whose library row has `projectiles` and neither an attack nor a save (Magic Missile) `combat.request` takes `{ kind: 'darts', mapId, actorTokenId, targetTokenIds, darts, damage: { expression, parts?, terms? }, spell, typed?, casting?, secret? }`. Each creature stands once in `targetTokenIds`, and `darts` says at the same place how many strike it. Together they are as many as the row has at the slot, else the request is refused with nothing counted or spent; so is a spell the library has no such row for. Nobody rolls to hit and nobody saves. `damage` is one dart's and is rolled once for all of them (`typed`: one total for each of its parts that has dice, as in `combat.damage`). The event has the kind `cast` with `against: null`, `damage` holds one dart's, and `targets[]` have `darts`, the `outcome` `hit`, and `damage` for all darts at the creature, each against its defenses on its own. Who can cast Shield is offered it before the damage is rolled. Where it is used, and where the spell still holds on the creature, the `outcome` is `miss` and nothing is taken. As it is applied each dart is a hit: a concentration save each, and at 0 hit points a failed death save each. Darts that bring a character to 0 do so in one blow. `darts` goes to who is sent the target and the caster.

**Whom Sculpt Spells spares, corrected (5E).** Where the caster's sheet has Sculpt Spells and the spell of a save is an evocation, the GM's copy of its event says `spares`, how many creatures it may spare. `combat.spare { eventId, tokenId, on }` (GM only) puts a target of the event under it or takes it off, as long as nothing of the event is applied. One spared passes without a roll and takes nothing. One no longer spared makes its save: its player is asked with `combat.save.prompt`, the server rolls for any other. Answered `{ ok: true }` or `{ ok: false, error }`; the event is sent again.

**An applied event taken back (5E).** `combat.undo { eventId, targetTokenId?, again?, changedToo? }` (GM only) takes back what applying an event changed, for one target (the other tokens of its sheet with it) or for all, and nothing else: hit points, temporary ones and a form's, death saves, a concentration that ended with what it held, effects with their conditions, a ward, the reaction and the slot a target spent against it, and what doors and wall pieces lost to the area of a siege weapon (with the last of its targets). The GM's copy of an event says `undoable: true` where there is something to take back. Hits may be taken back in any order: what came after is worked out again without the one that goes. The event stays `applied` and is sent again with `targets[].takenBack: true`, to a player only on a target that shows them something put on. A player hears of an undo only where their own copy changed: of the event, the map, the effects, the order, a sheet or the areas. Everyone else is sent nothing, and the entry keeps its time and place. What was changed since by anything that is no applied event stays and is listed for the GMs in `targets[].leftAsIs` (`{ what, now, back }`); the same request with `changedToo: true` takes it back as well. `targets[].ranOn`, for the GMs too, says in lines what ran on and stays. `again: true` puts it on again. Answered `{ ok: true }` or `{ ok: false, error }`; the new values go out as always (`character.hp.updated`, `character.updated`, the map, `effects.state`, the areas, the initiative). `reactions.request_state` sends a GM the newest five such events of the last hour again. The spell slot its caster spent goes with it: the sheet's save names the event (`castEventId` of `PUT /api/characters/:id`), and the event's last target taken back gives the slot back, once, unless a rest gave it back since.

**The table's Undo.** What a page did by hand can be taken back by the member who did it, and by nobody else. After such an act the page that did it is sent `undo.step { id, label }` (`label`: `Goblin moved`), newest last. A step is: a token moved on its scene, added, duplicated, deleted, hidden or shown; its hit points, conditions and the XP of a sheet set by hand; typed damage and healing; an effect given or ended; a combatant added, removed, given an initiative or a place in the order; a turn passed on. The same for a REST request that names the page's socket in `X-Socket-Id` (the token routes and `PUT /api/characters/:id`); without the header no step is kept. Rolls, messages, rests, time passed and imports are none.

`undo.take { id, again? }` takes the step back, or with `again: true` does it again, and is answered `{ ok: true, said }` or `{ ok: false, error, gone? }`. What the act changed must still stand as it left it: otherwise nothing is written and `error` says so (`Goblin has been moved since.`). `gone`: the step can never be taken back now. The sender needs the rights the act needed, by the role they have now: a spectator takes nothing back. A move by who is no GM goes back only in the turn it was made in, or while there is still no fight. An effect, an area or a summoned creature that hung on a concentration comes back only while its holder still has that one; else it is left out, for `again` too, and `said` ends with a sentence that names it (`ok: false` where nothing else was in the step; to a player who may not know of it or of its holder, the answer of a step that is gone). A move taken back gives its movement back and sets off no opportunity attack, trap or zone and neither ends nor brings back a grapple, which `said` tells where the two are out of reach now or the move had ended it; what the fog showed stays shown. A turn taken back is the earlier turn's marker alone. The server keeps the last 30 steps of each member in memory: a restart forgets them, as does leaving the campaign (services/tableUndo.ts).

**What a hit causes besides (5E).** An attack names the stat block entry it is made with in `weapon.name`, a save the entry that asks for it in `action: { name }` (optional, new). Where that entry's text has a rider the server can read (utils/creatureRiders.ts: a condition with its save and duration, an escape DC, damage behind a save), and where a feature, item or effect of the attacker's sheet has a `trigger` with `on: 'hit'` (rules/effects/model.ts), it follows by `automation.effects` (services/hitFollowUps.ts). As the event is resolved, after the reaction window, the server rolls the save each asks (a player's creature too; the roll is labelled "Save"), adds the damage behind it to `damage` and to the target's, and proposes its conditions as `consequences`. `auto` puts them on at once for the GM's own event; `suggest` and a player's event wait for the one `combat.apply`; `manual` rolls and proposes nothing. The GMs' copy of each target carries `followUps: [{ name, from: 'action' | 'feature', result: 'takes' | 'saved' | 'immune' | 'notFor' | 'byHand', does, notes?, save?: { ability, dc, roll? }, damage?, effect?, clock?, lasting? }]`: `does` is it in words, `notes` what is left to the DM (text no field holds: an entry with such text alone gives one follow-up of notes, `does` empty); a consequence that comes from one has its place in the list as `followUp`. `lasting` is what the hit keeps on a 5E character's sheet beyond the fight: `{ kind: 'hpMax', damage? }` (the maximum lowered by the damage taken, of that type, temporary hit points counted and what an Arcane Ward took not: `damage.warded`, GMs only), `{ kind: 'score', ability, reduceBy }` or `{ kind: 'curse', name, daily? }`, each with `ends`. It is proposed as an `effect` consequence and put on as `character.lasting.give` would (`character.updated`, `character.hp.updated`; services/lastingChanges.ts); its `source` is the entry's name where every player is sent the attacker with its name, else `Unknown creature`, and a lycanthropy is then `Lycanthropy` on the sheet and in the event; a sheet that can hold no more effects is told to the GMs in an `effect.hook`; a target without a sheet, or in another form, is `byHand`; a maximum or a score of 0 is told to the GMs in an `effect.hook`. No player is sent `followUps`, `followUp` or `action`: they read the condition once it is on, as a spell's. Damage of the hit itself ("plus 10 (3d6) necrotic damage") is rolled with the attack where the request's `damage.parts` have no part of that type. A trigger with a `cost` (another feature's points or uses: Stunning Strike, 1 Ki) is offered first: in a fight, and unless `automation.effects` is `manual`, the attacker's controller and the GMs get a `reaction.offer` of `kind: 'event'` whose `reactorTokenId` is the attacker, one card per feature, and the event waits as in its reaction window. It spends no reaction. `reaction.resolve` `use` pays once and the follow-up runs; `skip`, the timeout or `combat.resolve` leaves it out; without enough left no card is sent; outside a fight there is no card and a follow-up `byHand` says so to the GMs. The GMs' copy says `offered: [{ name, spent }]`. Nothing follows for a target that is dead, killed by the hit or gone, or whose attacker is gone. In `effects.state` the effect is named after its condition; a grapple is the contest's `Grappled` and ends with the grappler's reach; `effect.escape: { dc, ability? }` goes to the GMs, to the creature's own player, and to all with `playersSeeTargetNumbers`. An attacker's `defensePierce` modifier counts against the target's defenses in attacks and spells of combat events. Where the target's player throws the dice by hand (below), a hit's save is asked before anything follows: the event stands at `rolled` with its target `pending` (to a player only where they read that save), the GMs also read `askedSaves`, and the target's player and the GMs get `combat.save.prompt` with `action` and `at` (which of the hit's saves, asked one after the other). `combat.save` answers it, with that `at` where the client has it; `choice: 'pass'`, the GM's alone, makes no save, so nothing of that follow-up happens. `combat.resolve` has the server roll what is not answered.

**Dice thrown by hand.** `dice.hand { characterIds }` says for which characters this page's player has **Roll real dice** on, all of them each time (at most 100 ids; `{ ok: true }` where acknowledged). It holds for this connection, is told to nobody, and counts only for a character its sender plays. For those, and for every player's creature where the campaign's `automation.dice` is `table`, the server rolls no save without asking: a hit's as above, and any other it would roll by itself (a zone's, an aura's or a trait's, a turn hook's, a ward's, at 0 hit points, of the weather, a day of travel or downtime, a sentient item's) as `check.prompt`, with `check.state` to the GMs, `byApp: true`. What the save decides waits for `check.answer`, the turn and the time do not. `check.close` ends it without a save: it is the GM's by hand. A save a player must not know of is rolled as before, and so is one a reaction asks of who attacks or casts: its event is locked meanwhile.

A 5E character whose hit points drop to 0 is out of its rage, and of any feature state that ends so, at that moment: the effect rows and the entries of that name on its sheet are removed, and the GMs and its player are told by `effect.hook` (services/unconsciousStates.ts).

**A stat block's traits (5E).** The SRD traits of `utils/rules/creatureTraits.ts` count by their name, on a token without a sheet and on a character in the form of a stat block. Saves the server rolls have the advantage of Magic Resistance, Brave, Fey Ancestry and the others where what the save is against is known (a spell, poison damage, a condition the spell gives). An attack's `1d20` becomes `2d20kh1` and its `2d20kl1` a `1d20` with Pack Tactics, where `automation.conditionsOnRolls` is `auto` and an ally the asker is sent (for a GM's attack on a player's creature: that player) stands able within 5 feet of the target; `roll.settled: true` keeps the d20 as sent (an advantage and a disadvantage cancelled in it already, or its roller picked the mode). Damage dealt by `token.damage`, a combat event or a zone that takes a creature with Undead Fortitude to 0 asks its Constitution save (DC 5 + the damage taken; none for radiant damage or an event's critical hit) by `automation.effects`: `auto` rolls it and a success leaves 1 hit point, `suggest` rolls it and `manual` only says it is owed, the hit points then the GM's to set. The save is a secret roll of the GM's and the outcome an `effect.hook` to the GMs alone. The names of the traits counted are in `combat.event` as `targets[].byTraits`, sent to GMs only; where a save's d20 was entered from the table (`choice: 'face'`) they are in `targets[].traitsNotRolled` instead, also GMs only: that advantage was not rolled.

**Items their player does not know (5E).** An item given with `unidentified` (`POST /api/campaigns/:campaignId/characters/:characterId/inventory`) is on the sheet as the DM described it; what it truly is, is kept apart and sent to the DM alone (`GET .../item-secrets`). `item.identify.ask { characterId, inventoryIndex, name }` (the character's owner) asks the DM about the item at that place, whose name must be `name`. It is answered `{ ok: true, asked: true }`, the same for an ordinary item. The DMs' sockets are sent `item.identify.asked { characterId, characterName, userId, inventoryIndex, name, secretIds }`, `secretIds` naming the entries that carry that name (empty for an ordinary item); the question is not stored, so a DM who is not connected does not get it. While a question about an item is open, asking again is answered the same and sends no second one; it is over once that list changes, or after half a minute. `item.secrets.changed { characterId }` tells the DMs' sockets that the list of a character's entries changed: one was given, identified or deleted. An identified item reaches everyone as `character.updated`, and as a chat line.

**Effects on an item (5E).** An inventory row may carry `effects`, the list a feature entry has (validators/effects.ts), which count while the item is in use, in place of its SRD mapping; `effectsOff` switches both off. The server stores an instance's mapping (`FeatureMapping`, kind `item`, owner `*`) there when the DM gives the item, when a sheet is saved with a new row of that name, and in `POST /api/characters/:id/feature-sync` for a row that has none (a change with `item: true`, its `index` the row's place). A save that leaves the field out keeps the stored effects; an empty list takes them off. The row of an item its player does not know has only what the instance maps to the name on it.

**Cursed items (5E).** A curse only the DM knows of is sent to nobody else; the DM sets it over REST (`PUT .../item-curses`). `item.curse.revealed { characterId, characterName, inventoryIndex, name, curse: { text, bindsAttunement, bindsWearing } }` goes to the DMs' sockets and the character's owner when it shows itself: the owner's save attuned the item or put it on, or the DM revealed it. The sheet in `character.updated` then holds it as the row's `curse`, for everyone who reads the sheet. `item.curse.notice { characterId, characterName, name, secretId, revealOn, why }` goes to the DMs' sockets alone. `why` is `unclear` where such a save was made and two rows or curses could be meant, so nothing was revealed, `gone` where the owner's save left the item under another name, and `laidDown` where it took the item off, gave it away or used it up. Rows have no id, so where several rows change in one save, `gone` and `laidDown` are a guess. An item used up over the socket (`item.use` and the other `item.*` events) sends neither.

**The death of an attuned character (5E).** `character.died { characterId, attuned }` goes to the DMs' sockets alone when a save of the sheet, a change of hit points or a death save kills a character attuned to `attuned` items (one or more). SRD 5.1 ends attunement on death; nothing is changed, the DM ends it on the sheet.

**Event prompts.** The DM lists moments of their own rules (`PUT /api/campaigns/:campaignId/event-prompts`), and as one happens the DMs alone are sent `event.prompt { id, labels, who, save?, tableId?, note?, entries?, boons? }`. `half`: a creature's own hit points fall from above half of the maximum, rounded down, to it or below; `zero`: they reach 0; `critical`: a critical hit; `bigHit`: at least `amount` damage reaches them, what goes past 0 included; `turnEnd`: its turn in the initiative order ends. Temporary hit points and a borrowed form's do not count, and a creature that keeps no hit points makes no card. A character whose sheet every member reads is one of the `characters`, any other creature or sheet one of the `creatures`. `who` is `{ name, characterId?, tokenId?, mapId? }`. A moment that fits several entries makes one card: `labels` has them all, `save`, `tableId` and `note` are the first there are, and `entries` lists each entry with its own. Nothing is rolled: a save is asked for with `check.request`, a table rolled over HTTP. Cards that follow each other within a second count as one event: after 20 of them one more card, `{ id, labels: [], who: null, more }`, counts the rest, sent again under the same `id` as it grows. A card with `boons: { mapId, tokenIds }` is another kind: these creatures have just been summoned, a feature of their summoner (`labels`) would change them as `note` says, and `automation.effects` is `suggest`. `event.prompt.close { id, apply: true }` gives it to them. `event.prompt.close { id }` (DM only) takes a card from every DM's page, who are sent `event.prompt.close { id }`. The last 20 cards are kept in memory and sent to a DM who asks with `reactions.request_state`; a restart forgets them.

**Sneaking as a group (5E).** Each creature rolls its own Dexterity (Stealth) check; there is no group check and no DC. `stealth.ask.party {}` (GM only) asks every living player's character on the map the table is on, as `check.request` with a Stealth check does, and is answered `{ ok: true, request }`, with the request that is open already where one is; `request.unasked` are those without a player at the table. `stealth.roll.group { tokenIds, mode?, bonus? }` (GM only, 1 to 100 tokens) rolls for each token by itself as `stealth.roll` does and is answered `{ ok: true, rolls: [{ tokenId, total, rollId }], failed: [{ tokenId, error }] }`; `bonus` counts only where the server can read none. A Stealth check of any request is kept as `stealth.roll` keeps one, for the token the DM named, else the character's token on the map the table is on, and is as secret: its roller and the GMs read the roll and the total, and another player of that creature is sent `check.answered` without a result. In `check.state` the result then has `kept`, the id of that token. It is always rolled, also where `rules.autoSuccess` would pass it. `stealth.clear { party: true }` (GM only) forgets the totals of the party's side on that map and leaves the others.

Every page of whoever rolled a total is sent `stealth.kept { tokenId, mapId, total }` as it is kept, whichever event rolled it, and again on `reactions.request_state` for each token that still hides, always with the total they rolled themselves, also where the GM has rolled for that token since; and `stealth.ended { tokenId }` as it ends. The GMs' pages are sent `stealth.hiding { mapId, hidden: [{ tokenId, total }] }`, every total kept on the map the table is on whoever rolled it, each time one is kept or ends, and on `reactions.request_state` where there is one.

**Hiding that ends (5E).** A kept Stealth total is forgotten with the end of a fight that ran (not with an order emptied before its start), once its creature attacks (a grapple and a shove too), and once it casts a spell with a verbal component, by `automation.standardActions` (`services/stealth.ts` endHiding). The GMs read it as an `effect.hook` line. Whoever rolled that total gets `stealth.ended { tokenId }`, here and where the GM clears it, a fight that ran is ended or the table goes to another map: a player only while the token is theirs and shown, and never for a total the GM rolled, unless it took the place of that player's own.

**Turn Undead and the weaknesses of undead (5E).** `undead.turn { mapId, tokenId }` (the GM, or the player who controls the token of a character with 2 or more cleric levels) asks each undead within 30 feet of the cleric for a Wisdom save against the sheet's spell save DC: a token without a sheet whose stat block's type is undead, above 0 hit points, on the same layer, hidden or not, unless it is unconscious, petrified, or both blinded and deafened. It is answered `{ ok: true }` before anything is worked out, the same whatever is there; the same request again within 5 seconds does nothing and is answered `{ ok: true, repeated: true }`. It spends no use of Channel Divinity: the sheet does, after an answer without `repeated` (a player whose sheet counts none left is refused, so ask first and spend then). `automation.effects` decides the rest. `auto` rolls every save. `suggest` holds one card for the GMs, `undead.turn.card { id, mode, mapId, clericTokenId, clericName, dc, targets: [{ tokenId, name, challengeRating, destroyedOnFail, advantage? }] }`, sent again by `reactions.request_state` and answered by `undead.turn.resolve { id, choice: 'resolve' | 'skip', leaveOut?: tokenId[] }` (GM only); `undead.turn.closed { id, choice }` tells the GMs it is answered, or replaced by the cleric's next one. `manual` sends the card with `id: null`, to act on by hand, as every mode does where no undead is near (`targets: []`). The saves are secret rolls; Turn Resistance, Turn Defiance and Magic Resistance give advantage. A failure puts the effect Turned on the creature (no reactions, 10 rounds, ended by any damage; how it must move and act is said to the GM as its turns start), or destroys it where its challenge rating is within the cleric's limit: 0 hit points, the token stays. Then `undead.turned` goes out: to the GMs `{ mapId, clericTokenId, dc, results: [{ tokenId, name, challengeRating, destroyedOnFail, advantage?, outcome: 'turned' | 'destroyed' | 'stands' | 'byHand', total, note? }] }`; to a player or spectator `{ mapId, clericTokenId, results: [{ tokenId, outcome: 'turned' | 'destroyed' }] }`, only creatures they are sent whole and only where they are sent the cleric, and nothing at all where that leaves none. What a failed save changes goes out as `map.changed`, `initiative.state` and `effects.state` only to the members whose own copy of it changed (the GMs always).

`undead.weakness { mapId, tokenId, weakness: 'sunlight' | 'runningWater' | 'stake' }` (GM only) sets off what `utils/rules/creatureTraits.ts` holds for the creature's traits, answered `{ ok: true, damage?: { amount, type, byHand? }, effectId?, destroyed?, note? }`, or refused where it has no such weakness. One call is one turn's worth: sunlight's disadvantage lasts until the creature's next turn starts, a stake's paralysis until the effect is ended. Its effects are hidden from the players.

**Turn the Unholy (5E).** `undead.turn { mapId, tokenId, feature: 'Turn the Unholy' }` is the same for a paladin of 3rd level or higher with the Oath of Devotion: fiends and undead, the paladin's own DC, nothing destroyed. The server takes the use of Channel Divinity itself before it answers (the sheet must not spend one as well); a player with none left is refused, the GM gets a `warning`. `undead.turn.card` and `undead.turned` then carry `feature: 'Turn the Unholy'`; for Turn Undead they carry none.

**Search, and Help outside a fight (5E).** `economy.use { tokenId, action: 'search', typed? }` marks the action and, where `automation.standardActions` is `auto`, rolls Wisdom (Perception) against the Stealth totals of who hides from the creature. It is answered with `search: { total, rollId }` beside `economy`, the same whether anybody hides; the DMs are told what was found with `effect.hook { effect: 'Search', text, tokenId, outcome }` (`outcome` as an asked check's of kind `hidden`). `typed` is the total thrown with real dice, taken with `auto` alone. With `suggest`, for a player with real dice who sent no total, and where nothing gives the bonus, the DMs are told that the creature searches, with `ask`, the body of a `check.request` ready to send. With `manual` only the action is marked. While no fight is running `economy.use { tokenId, action: 'help', help: 'check', targetTokenId }` takes nothing and puts `Helped` on the creature until its next ability check, for a minute at most and with every setting of `automation.standardActions`; it is answered `{ ok: true, helped: targetTokenId, warning? }`.

**What an attack or a cast takes of the turn (5E, server side).** In a running fight, on the actor's own turn and by `automation.standardActions` (`auto` marks and refuses what is over, `suggest` marks and answers a `warning`, `manual` does neither; the GM is only warned), a `combat.request` marks the actor's `economy`: the first weapon attack marks `action` and sets `attacks: { left, of }` (Extra Attack, or a stat block's Multiattack; both `null` where its text gives no number or is read only in part; `multi: true` for a Multiattack, which a grapple or shove is no part of), the next ones count down. An attack with a net is the only one of its action (SRD 5.1, "Special Weapons"): after another weapon's attack of the same action it is refused to a player in `auto` with `anyway: true`, and goes on when sent again with `anyway`; the GM, and a player in `suggest`, is told in the `warning`. A spell takes the slot its casting time names, once for all attacks of its group (one of 1 action that a `bonusAction` modifier names, `castCantrip` or `cast` and a school, takes the bonus action instead where the action is used and the bonus action is free: a sheet's spell the library has, and not a ritual, an item's cast or one sent with `spend: false`); a reaction spell takes the reaction on any turn. Fields any request may add: `requestId` (sent again with the same one, the first answer stands, with `repeated: true`, and nothing counts twice), `spend: false` (keeps the slot in `suggest`), `castFrom: 'ritual' | 'item' | 'scroll' | 'feature'` (a cast that asks for no prepared spell), `goesOn: { slot? }` (no new cast: it goes on with a spell that runs on the caster, by concentration or an effect of it, and takes the slot the SRD spell's text names, else `slot`, which an attack, an effect or a healing has to name then; one attack each time; where the spell does not run, that is told and it counts as a cast). A GM's `secret` request marks nothing and leaves Help standing, which the answer says. An attack also: `bonus: 'offHand' | 'martialArts' | 'flurry' | 'frenzy' | 'feature'` (a bonus attack; a row named "(Off-hand)" is one without it) and `haste: true` (Haste's extra action takes it before the action is used up; after that it does by itself). A `bonus: 'flurry'` strike of a combatant is listed in `economy.flurry` (event ids, to the DM and the controller) in every mode, a GM's `secret` one too, and the answer says `ki: true` where it begins a flurry (the client spends 1 ki) and `ki: false` where it is the second strike of one; off that creature's turn a player is refused with `Not your turn`. `undo` of a strike answers `ki: true` once no strike of its flurry is left. `economy.use { tokenId, action: 'sleightOfHand' | 'thievesTools', slot: 'bonus' }` marks the bonus action of a character with Fast Hands (a player without it is refused); the check is a roll of its own. `economy.use { tokenId, action: 'actionSurge' }` frees the action once a turn and answers `spent`: `false` where nothing was spent (the action not used yet, the surge used), which `auto` refuses to a player; `economy.set { tokenId, patch: { undo: { event } } }` gives back what the attack or cast of that combat event took, the event itself stands, the effect Frenzy it put on and the effects its moments set (services/moments.ts) do not. `economy.attacks`, `bonusAttacks`, `hasteUsed`, `surged` and `counted` (each attack and cast with its event `id`, what it `took`, and the `rays` a cast has left) are sent to the GM and the token's player only.

**One attack against each creature near (5E, server side).** An attack's `combat.request` with `sweep: "Whirlwind Attack"` (or `"Volley"`, or an instance's feature: a modifier `{ kind: 'attackOption', on, sweep: { ofSelf } | { ofPoint } }`, distances in feet) is one of the attacks that feature makes for the whole action, each a request of its own. The first marks `action` and leaves `attacks` at 0; each is kept in `counted` as `sweep: { feature, target }`. By `automation.standardActions` a player is refused, and the GM warned: for a second attack on the same creature, a target too far off (for `ofPoint`: more than twice the distance from an earlier one), a sheet without the feature for that weapon, and an action used already. It is no Attack action, so it opens no bonus attack that asks for one.

**Spells held until they go off (5E, server side).** `economy.use { tokenId, action: 'ready', trigger, spell: { id?, name, slotLevel? }, endsConcentration?, spendSlot?, anyway? }` casts a spell of 1 action with Ready: the slot is spent (by `automation.slotsOnCast`; `spendSlot: false` keeps it in `suggest`, `manual` and a creature without a sheet are told to mark it), its material components are asked for, and the sheet concentrates on it with `concentration.holding: 'readied'`. Where the character concentrates already it is refused unless the request says `endsConcentration`. `economy.readied` is then `{ trigger, spell: { id?, name, slotLevel }, released? }`. Once the reaction card is used, `released` is true and the concentration on holding it is over: the next `combat.request` with that spell takes nothing of the turn, asks for no components and opens no Counterspell window, and the client spends no slot. Where the next turn starts first, or the sheet stops concentrating, the spell is lost with its slot. A casting time of a minute or more, with the campaign's rule `longCasting` on, is begun with `action: 'castLong'` (`spell`, `ritual?`) and gone on with by `action: 'castOn'`, one action each turn, ten turns a minute: `economy.casting` is `{ spell, rounds, done, at }` (`spell.ritual` where it was begun as the ritual, and then only a cast with `castFrom: 'ritual'` is the finished one) and goes on past a turn start, the sheet's concentration says `holding: 'casting'`. No slot is spent. It is broken off by a turn that ends without the action and by a broken concentration; `economy.set { casting: null }` breaks it off by hand. With `done` at `rounds` the spell is cast by `combat.request` as any other but for the turn. In a fight a `combat.request` with such a spell and no finished casting is refused to a player in `auto` and answered with a `warning` otherwise. The GM and the creature's player are sent `readied` and `casting`, and `effect.hook { effect, text, tokenId }` when a held spell is lost; other readers of the sheet see the concentration without the spell's name. Once such a cast stands, the server takes `holding` off the sheet and, for a concentration spell, keeps the concentration as the spell's own, so the effects the cast put on stay until it ends. A stat block creature holds a spell by `creatureState.concentration` in the same way: beginning ends its old concentration, in `suggest` the GM is asked first (refused unless `endsConcentration`), a player who controls it is not. A sheet that concentrates on the spell itself while its casting is under way has cast it: the casting goes without a notice. The card of a readied spell that is lost closes (`reaction.resolved`, `skip`), and its use is refused without spending the reaction.

**A bonus action opened by something done this turn (5E, server side).** A feature's modifier `{ kind: 'bonusAttack', hook: { on, with?, unlock } }` opens a bonus action attack, shove or grapple, once a turn and on the holder's own turn alone. `on`: `meleeCritOrZero` (a critical hit with a melee weapon, or a creature reduced to 0 hit points with one), `attackAction`, `hit` or `dash` (the Dash action, not one taken as a bonus action); `with`: the weapon that opens it, any of up to four `{ kind?: 'unarmed' | 'improvised', names?, properties?, hands?: 1, melee? }`; `unlock`: `{ do: 'attack', with?, dice?: { count, sides }, straight?: { damage } }`, `{ do: 'shove', straight?: { push: 10 } }` or `{ do: 'grapple' }`, `straight` for at least 10 feet walked in one straight line just before, after `dash` only. The GM and the token's player are sent what is open now as `combatants[].economy.open`: `[{ feature, do, with?, dice?, damage?, push?, hidden? }]`, absent for none; nobody is sent the events behind it, and a kill of a creature its player is not sent opens it to the GM alone (`hidden: true`); a critical hit on one opens it to the player too, whose own roll it is. `counted[].unlocked`, the feature an opened bonus action was taken by, is the GM's alone. An attack counts as melee up to a range of 10 feet, so a thrown weapon sent with its longer range is none; the attacks of a stat block's Multiattack count as `attackAction`. It is taken with `combat.request` `bonus: 'unlocked'` or `contest.start` `slot: 'bonus'`, both with an optional `feature` (its name, where several are open). The server puts `dice` in place of the weapon's own and adds `damage` itself, so the request sends the weapon's plain damage. It takes the bonus action and no attack of the Attack action. One that is not open is refused to a player in `auto` (a contest in `suggest` too) and answered with a `warning` otherwise; `manual` marks no slot. Off the creature's own turn none is open. `economy.set` `undo: { event }` of the attack that opened it closes it again.

**A save before an attack (5E, server side).** A `ward` modifier (Sanctuary, Tranquility, Nature's Sanctuary) asks the attacker's save of `combat.request` (an attack, or a harmful spell without an area) and `contest.start`, once nothing else can refuse it; what it took of the turn goes back on a failure. `automation.effects` decides: `auto` rolls it and refuses the request on a failure, until something of the attacker's turn is spent or another creature is attacked; the DM's same request again goes on. `suggest` rolls it and answers with a `warning`, `manual` only warns. A player is told of no ward they are not sent: their request goes on as any other and `effect.hook` tells the GMs alone. An effect with `inState.ends` `harming` ends as its holder attacks or casts a spell at an enemy.

**Features held by concentration (5E, server side).** `effect.apply` of a state whose feature has a cost or is held by concentration (Draconic Presence) is worked out from the stored sheet: the cost is taken and the sheet concentrates on it in the same step, once for the same request; a player with too little left is refused.

**An attack turned on another creature (5E, server side).** A melee attack that misses a creature with a `redirect` reaction (Stand Against the Tide) opens a `reaction.offer` with one option for each creature within the attack's reach that its player is sent. `use` repeats the attack against the one picked as an event of its own, at no cost to the attacker. The reach is `weaponAttack.range`, else the one the stat block entry names. The d20's mode is worked out for the new target from `roll.own` (`{ adv?, dis? }`, the attacker's own part of the mode, sent beside a d20 that is not plain) and what the new target gives. A d20 that is not plain and has no `own` stands as sent, and the GMs read so in the target's `byTraits`.

**Features that heal (5E, server side).** `feature.heal { requestId, characterId, featureIndex, featureName, targets?: [{ tokenId | characterId, points?, cures? }], anyway?: true, spell?, spend? }` uses a feature whose effects hold a `heal` modifier (Lay on Hands, Preserve Life, Second Wind, Wholeness of Body); without `targets` on the character itself. The server checks the feature, what is left to give (more is refused, to the GM too), the targets and whether the character can act, takes the action or bonus action by `automation.standardActions`, rolls the dice, and writes the use and the healing together; a player's healing does not wait for the GM. `cures` (Lay on Hands, 5 points each) end a disease or a poison. The same `requestId` again gets the first answer with `repeated: true` and heals nothing. Answered `{ ok: true, total, points?: { spent, left }, healed: [{ tokenId | characterId, gained? }], warning? }`: `gained` only to who reads that creature's hit points. A player is asked back with `{ ok: false, error, ask: 'range' | 'cures' }`, nothing spent, and goes on with `anyway: true`; the GM gets a `warning`. A feature that ends a spell (Cleansing Touch) ends a harmful one the sender is sent. Where they are sent only others it answers everyone, the GM too, `{ ok: false, error, ask: 'spell', spells: [{ id, name }] }` with those alone, nothing spent, until `spell` names one by its id; `anyway` picks none. A `spell` that is hidden is refused as one that is not there. The roll is logged as a spell's healing is, and `effect.hook` tells the GMs alone who got what: nothing for an undead, a construct or a creature that is full is said to a player.

**Features that work by chance (5E, server side).** `feature.chance { requestId, characterId, featureIndex, featureName, spend? }` uses a feature whose effects hold a `{ kind: 'chance', atMost, restDays?, action }` modifier (Divine Intervention: percentile dice at or below the cleric level). The server takes the action by `automation.standardActions`, throws the d100, and spends one use whatever it shows. After a success the character carries an effect named "Divine Intervention: used" for `restDays` days, written together with the use: `time.pass` counts it down, no rest ends it, and while it lasts a player is refused with the days left (the GM gets a `warning`). With `automation.effects` `manual` the days are only said. Answered `{ ok: true, success, rolled?, atMost, warning? }`; the same `requestId` again gets the first answer with `repeated: true`. The roll's `purpose` in the log says the number and the result; on a sheet not every member reads, and for a hidden token, it is secret. `effect.hook` tells the GM and the character's owner of a success.

**A feature picked from after a hit (5E, server side).** Where several `trigger`s on a hit of one feature carry an `option`, the attacker is offered them after the hit on one card, as a follow-up with a `cost` is: `reaction.offer` of kind `event` with one entry of `options` for each, answered with `reaction.resolve { id, choice: 'use', option }`. At most the one picked follows. A trigger's `bonus` holds it back to the hits of that bonus attack (`bonus: 'flurry'` of the `combat.request`: Open Hand Technique), and its action may be `{ push: feet }`: the target is moved straight away from the attacker as the event is applied, as by `token.push`, and the consequence reads `{ kind: 'moved', feet }`. The players' chat line names neither the feature nor, for a secret event, who pushed. Outside a fight, and with `automation.effects` `manual`, no card is offered and the GMs' `followUps` say what may be picked.

**Features that ask for a save (5E, server side).** A `combat.request` of kind `save` may name a feature of the actor's sheet whose effects hold a `saveAttack` modifier (Breath Weapon, Intimidating Presence): `{ kind: 'save', requestId, mapId, actorTokenId, targetTokenIds, feature: { index, name }, place?: { anchorX, anchorY, angle? }, spend?, secret? }`. `index` is its place among the sheet's features. The GM, or the player who controls the token and owns the sheet, may send it. The server reads the DC, ability, dice, area, whom it leaves out and its cost off the stored sheet; a request that carries `area`, `ability`, `abilities`, `dc`, `damage`, `onSuccess`, `action`, `spell`, `casting`, `castFrom` or `goesOn` as well is refused. A cone or a line needs `place` with an `angle`, its anchor in the actor's own space; a sphere with a range needs `place`, one about its user none; against one creature `targetTokenIds` holds that one and there is no `place`. The use, or the cost from another feature, is written with the event, once for a `requestId`; a refused request costs nothing. A player with no use left, out of range, or against a creature that succeeded within the last 24 hours (Intimidating Presence) is refused; the GM gets a `warning`. Everything after that is as for a spell's save: `combat.save.prompt` (with `feature`, its name, where the player may know who asks), `combat.apply`, the automation settings. The event carries `feature: { name }`; the GMs' copy also what a failure and a success leave. A creature the feature does not work on stays in the event as a success without a roll, and only the GMs' copy says so (`targets[].leftOut`: `'ally'`, `'type'`, `'senses'`, `'charmImmune'`). Intimidating Presence used again on a creature it frightens asks no save: the event is of kind `effect` and the condition lasts anew.

**Gear used in play (5E).** `item.use` of a hunting trap places a trigger on the square of the character's token on the current map (DC 13 Dexterity, 1d4 piercing, `grappled` with a DC 13 Strength check to get free; each failed `effect.escape` costs 1 hit point); players are sent it without its DCs. Manacles, rope or chain (`targetTokenId`) put a `restrained` effect with an escape check on that creature; a player's only on one within 5 feet that is shown `grappled` or helpless, or one they play. A climber's kit anchors the character (the DM's fall notice then counts no more than 25 feet) and is not used up. A hooded lantern takes `light` (`lit`, `hooded`, `out`) and sets the light of the character's token.

**Healing potions given (5E).** `item.use` of a healing potion (the SRD's four by name, or a potion or elixir whose row `heals` and has a `useRoll`) heals the character itself, or the creature of `targetTokenId`: any the player is sent, within 5 feet on the current map; the DM goes on with a `warning`. It takes the action in a fight, never the bonus action. The server rolls the potion as a `heal` roll, or takes `typed: { total }` from real dice, refused outside what the dice can show. The potion is used up by the rule `ammoCharges`, and the healing goes the way of any other, death saves and a token without a sheet included. Answered `{ ok: true, item: 'healingPotion', done: true, spent, left, rolled, healed?, warning? }`: `rolled` is the dice, `healed` the hit points gained, sent to the DM and who plays the drinker alone. Where a creature is dead or keeps no hit points the player's answer is the same and the DM gets an `effect.hook`. With the table rule `potionMixing` the drinker counts as having drunk it, so a screen that uses `item.use` sends no `item.drunk` for the same potion.

**Torches, candles and lamps (5E).** `item.use` with `light: 'lit'` or `'out'` lights or puts out a torch, a candle or a lamp on the token of the character that carries it. Lighting takes the action in a fight, putting out takes none, and a lamp needs a flask of oil in the inventory. A light the DM or a spell set is refused, as for the lantern. `{ characterId, light: 'out' }` without `itemIndex` puts out whatever the character's gear lit, on every map (`left: 0`; refused where nothing burns). The light goes out by itself as the last such item leaves the inventory. Answered as other gear, `item` being `torch`, `candle` or `lamp`; lit already, `done: false`. What burned is counted for the character and the kind of light as `time.pass` and travel let time pass on the current map, unless `effectClock` is `manual`: with 10 minutes left and as it goes out, the DMs and who plays the character get `effect.hook { effect: 'Burn time', text, characterId, burning: { characterId, gear, minutesLeft } }` (`minutesLeft` 0: burned out; the DMs' copy has `tokenId`). The character's tokens on other maps go out with it. The torch or candle, or a flask of oil for the lamp, then leaves the inventory (`character.updated`); with `ammoCharges` on `manual` the line says to take it off by hand. A lantern lit from the inventory is told the same way and uses up nothing.

**Flasks thrown and injury poisons (5E, server side).** An attack's `combat.request` of a character's sheet whose `weapon.name` is an acid, an alchemist's fire, a holy water or an oil it carries ("Acid (vial)", "Lamp Oil (flask)"), with no stored attack row standing for it, throws that flask. The server puts the flask's dice, type and range in place of the request's `damage`, `traits`, `knockOut` and `weaponAttack`; the attack roll stays the request's. It takes the whole action, never one attack of it (with `haste`, `reaction` or a `bonus` other than `'feature'` it is refused); for a character with Fast Hands `bonus: 'feature'` takes the bonus action, and so does a throw without it once the action is used, and one piece by `automation.ammoCharges`, on a hit or a miss. A player is refused past 20 feet and where none is left, the GM is answered a `warning`. Holy water deals nothing to a creature that is no fiend or undead, or whose type nobody wrote down: it reads as an immunity, and the GMs' `followUps` say why. Alchemist's fire and oil deal nothing at once and leave an effect; the first fire damage a combat event deals to a creature `Covered in Oil` is 5 more and ends that effect. The GMs' copy names the flask (`flask`) and the oil a target's damage counts on (`targets[].oil`). With `automation.effects` `manual` these are said to the GMs and nothing is done. `item.use` of an injury poison (basic poison, the SRD's by name, or an item with an effect whose trigger `coats`) takes `slot: 'bonus'` the same way and names the `weapon` it coats: an effect on the character whose trigger on a hit holds only for that weapon, or for a weapon that fires that ammunition (a trigger's `weapon`). Basic poison's lasts 10 rounds. Any other stays until its `uses` are gone: one with the hit that delivers it, and one for each coated piece of ammunition shot, hit or missed. A hit in manual mode or a secret one counts none, and the event's `followUps` say so to the DMs. The DM's coat on a creature whose sheet not everybody reads is hidden.

**The ammunition offer (5E).** `ammo.offer { id, characterId, characterName, ownerId, attack, ammoName, left }` (server to the DM and the sheet's player, or as `ammo` in the answer to their own attack) is a piece suggest mode did not take; `ownerId` is the sheet's player. `item.ammo.spend { characterId, attack, offerId }` with the offer's `id` takes it once: sent again, by anyone, it is answered as before, with `repeated`.

**A stop between hit and damage (5E).** An attack's `combat.request` may carry `stopAfterHit: true`: on a hit, or where the target has no Armor Class to decide by, the event stays `rolled` with `awaitsDamage: true` until its damage is asked for (a miss does not stop, and `automation.attackDamage` `manual` has no damage step). Who controls the actor, or a GM, answers `combat.damage { eventId, additions }`, `additions` being `{ name, expression, type, versus?: { types, answer }, spend? }` (at most 7, `type: null` for the weapon's own; `versus` is what was said about the target's kind; `spend` 1 to 9 is the slot level the addition takes). The server takes that slot from the actor's sheet in the transaction that stores the damage, unless `automation.slotsOnCast` is `manual`, and refuses "No level N slot left" before any die is rolled. An answer without `spend` takes none: a page from before spends the slot itself. It is answered once: a second answer, or one for an event that does not wait, is refused, so nothing is spent twice and the sheet records a once-per-turn use only on `{ ok: true }`. The GM's `combat.resolve` rolls the attack's own damage instead. Reactions that can turn the hit into a miss (Shield) are offered before the wait, those that halve the damage (Uncanny Dodge) after it is rolled. Everyone sent the event gets `awaitsDamage`; the actor's controller and the GMs also get `damageQuestion { turnId?, targetType? }` (the turn of the hit; the target's creature type only where they may read it); `hit` and `additions` go to the GMs alone. A client that does not know `awaitsDamage` shows a hit.

**Dice thrown at the table (5E).** An attack's `combat.request` may carry `typed`, what its d20s showed in the order thrown: 1 to 3 whole numbers from 1 to 20, for a `roll.expression` that starts with a d20. The server adds the bonus and decides as ever, so a 20 is a critical hit and a feature may roll a 1 again (in the app). Where the roll has more d20s than were typed (the server may know of a disadvantage the page does not) the app rolls the rest, and where it has fewer the first ones typed count. Such an attack stops after a hit as with `stopAfterHit`, unless its damage has no dice. `combat.damage { eventId, additions, ask: true }` rolls and spends nothing and answers `{ ok: true, critical?, parts: [{ dice, low, high, flat, type }] }`: for each part the dice to throw (twice as many on a critical hit), what they can show together and the number the server adds; `parts` is empty where nothing can be typed. `combat.damage { eventId, additions, typed }` then takes one total for each part that has dice, in that order and without its `flat`, refused outside `low` to `high`; the additions are the same in both. Without `typed` the server rolls the damage, as `combat.resolve` does. Both rolls are logged with `(typed)` after their purpose. Who may send the attack or answer its damage may type for it, nobody else, in every campaign.

**Reactions beyond a hit (5E, server side).** In a fight, and with `automation.reactions` not `manual`, a combat event opens its reaction windows one at a time, in this order; every card is a `reaction.offer` with `kind: 'event'`, answered with `reaction.resolve { id, choice, option?, slotLevel? }` by the reactor's player or a GM.

| Window | When | Who is asked | What an answer does |
|---|---|---|---|
| `castSpell` | a `combat.request` with a `spell`, before anything is rolled; not for one gone on with (`goesOn`), a later attack of a cast (`groupId`: it waits with the first) or a cast with Subtle Spell | who has Counterspell and a slot, sees the caster within 60 feet and is not on its side | the event is over: `stage: 'applied'`, nothing rolled, `reactions: [{ name, by, cancels: true }]`. Above 3rd level and above the slot used it takes an ability check against 10 + the level, rolled by the server; one that fails leaves `failed: true` and the cast goes on |
| `allyAttacked` | an attack, before its roll | who has the Protection fighting style and a shield in use within 5 feet of the target, sees the attacker, and is on neither the attacker's side nor against the target's | the attack is rolled with disadvantage: `targets[0].reactions: [{ name, by, disadvantage: true }]` |
| `hit` | an attack that hits | the target: Shield, Uncanny Dodge (an attacker it sees), Deflect Missiles (a ranged weapon attack), and to the GMs alone a stat block's Parry (a melee attack by an attacker it sees) | `ac`, `damage: 'half'`, or `damage: 'less'` (the GMs read the points in `reduced`) |
| `damaged` | the event is `applied` and the target lost hit points | the target: Hellish Rebuke against an attacker it sees within 60 feet | a combat event of its own, a Dexterity save cast by the reactor. The first event waits for nothing. Retaliation (within 5 feet): a use spends the reaction, and the holder asks for its melee attack itself |

While an attack or a cast waits before its roll, its `combat.request` is answered as always (`{ ok, eventId, groupId }`), the GMs are sent it as `rolled` without a `roll`, and no player is sent anything of it, the asker included; `combat.resolve` skips its cards and resolves it at once. The cards are held in memory: after a restart such an event goes on as if everybody had skipped, once a member's page asks for the open events (`reactions.request_state`). The asker's End turn is refused with `An attack of this turn is not resolved yet`. A player's `kind: 'cast'` is the exception: every member who may be sent it has it at once as `applied`, End turn is not refused, and a second copy follows only with a reaction they are told of (a counterspell). The caster's own effect (`effect.apply` with `castEventId`) is put on at once too, with its temporary hit points; a counter ends it, brings back the row of the same spell it took the place of, and leaves the caster the lower of the temporary hit points held now and before. Sent after the counter it is answered `{ ok: true, applied: [], pending: [] }` and puts nothing on. A card reads "Orc casts a spell."; the spell's name and level stand on the GMs' card, and on a player's where the campaign's `playersSeeTargetNumbers` is on. A reaction of a creature a member is not sent is left out of their copy, or reads `Reaction` where it stopped the event; one from a stat block is told to GMs only. A card that is skipped, times out or is closed because another reaction settled the matter spends nothing. One that offers an attack in answer is not closed by that: the event waits for it, and its other options are refused.

Whatever the data says, every window but `hit` asks only who sees the creature that set it off. How a reaction is written as data, for a feature mapping or a feature's own effects: `{ kind: 'reaction', reaction }`, rules/effects/model.ts `ReactionHook`. `feet`, `sees`, `attack` (`melee` or `ranged`), `weapon` and `shield` say when it is offered; amounts are formulas.

**Reactions only a feature written as data has (5E, server side).** No SRD feature but Escape the Horde uses these; the cards, `reaction.offer` and `reaction.resolve`, are the ones above.

| Data | What it does |
|---|---|
| `{ kind: 'opportunity', rule: { do: 'ignoreDisengage' } }` | the holder is offered its opportunity attack although the mover disengaged |
| `rule: { do: 'onEnter', wields }` | one also where a creature comes into the reach of a melee weapon with that property in use. The card's `text` says "enters your reach", its `options` name the weapon |
| `rule: { do: 'onMove' }` | one also where a creature moves from one square to another inside the holder's reach. The card's `text` says "moves within your reach"; one card per move, whatever else the move does there |
| `rule: { do: 'spell' }` | the card lists two `options`, `attack` and `spell`. After `use` with `option: 'spell'` the holder's next cast in this turn takes the attack's place: a casting time of 1 action, that creature as its only target and no area, else a player is refused and a GM is warned |
| `rule: { do: 'notFromAttacked' }` | no opportunity attack from a creature its holder made a melee attack against this turn. What it attacked is never sent |
| `rule: { do: 'hindered' }` | an opportunity attack on its holder is rolled with disadvantage, where `automation.conditionsOnRolls` is `auto` (Escape the Horde) |
| a `trigger` with `on: 'hit'` and `opportunity: true` | follows only the hit of an opportunity attack: the `combat.request` attack on the mover after its card was used, in the same turn, or one with `reaction: true` |
| `reaction: { on: 'castSpell' or 'allyAttacked', do: 'attack' }` | the holder may make a melee attack against who cast or attacked: `use` spends the reaction, the attack is asked for as any other. `feet` counts to that creature; `unlessShared` (at `allyAttacked` alone, refused elsewhere) leaves it out where the creature attacked has the same feature |
| `reaction: { on: 'attacked', do: 'd20' }` | a window of its own before the roll of an attack on the holder. Two `options`, `...:higher` and `...:lower`: one more d20 is rolled with the attack and that one of the two counts. It takes one of the feature's uses besides the reaction. `targets[0].reactions[].d20` says which |
| `reaction: { on: 'allyAttacked', do: 'divert', to: 'holder', free? }` | a card before the roll of an attack on the mount the holder rides: the attack is made on the holder. `free`: at no reaction |
| `reaction: { on: 'falls', do: 'soften', amount }` | a card before the damage of the holder's own fall: that much less of it (Slow Fall) |
| `reaction: { on: 'falls', do: 'float', creatures, feet }` | a card as creatures fall within `feet`: the nearest `creatures` the holder sees, none of the other side, land unhurt (Feather Fall) |
| `reaction: { on: 'saved', do: 'evade' }` | a window once every save of an event is in, for a made Dexterity save that halves: `damage: 'none'`. The players read the event as `rolled` meanwhile |

`wields` (a weapon property) and `shield` say what must be in use.

**Casts with neither an attack nor a save (5E, server side).** `combat.request` also takes `{ kind: 'heal', mapId, actorTokenId, targetTokenIds, heal: { expression }, spell?, casting?, secret? }`, `{ kind: 'effect', mapId, actorTokenId, targetTokenIds, spell, casting?, secret? }` and `{ kind: 'cast', ... }` with the fields of `effect` and no target needed (at most `EFFECT_TARGETS_MAX` targets each). Who may ask and what is refused are as for a save, and the event's `against` is null. `heal` rolls once on the server, whatever `automation.attackDamage` says, for every target (`heal: { rollId, total }`, sent to all who are sent the event, and `targets[].heal`), and puts on the effect the spells table has for the spell too (Aid). It goes on through the hit point path of `character.hp.update` or the token's own hit points: never over the maximum, a form's hit points first, death saves as at any healing. `effect` rolls nothing and puts the spell's effect on every target. Both are applied as an attack is: at once under `automation.effects` `auto` for the GM's own event, otherwise with `combat.apply`; under `manual` no effect is proposed. An undead or a construct is given no healing: its `targets[].heal.withheld` (`'undead'` or `'construct'`) says so to the GMs alone, who heal it by hand. `cast` is `applied` at once and changes nothing. It also takes `said: { from?, options? }`: the feature or the item it comes from, and the Metamagic options and Overchannel the sheet has worked into its own dice. They change nothing and are told in the event, `from` and a ritual (`castFrom: 'ritual'`) as `spell.from` and `spell.ritual`, to everybody who is told the spell. After applying, `targets[].heal.amount` is what the creature gained, sent only to who may read its hit points; to anyone but a GM no more than up to the maximum they are sent (`heal.told`, sent to GMs alone, is that number where it differs). An event without targets goes to the GMs, the actor's controller and who is sent the actor's token.

**Material components (5E).** The campaign rule `rules.materialComponents` (`off`, the default, `costly` or `all`) makes a `combat.request` with a `spell` ask for the spell's material in the caster's inventory: priced and consumed ones, or every one (a component pouch or the class's focus stands in for one without a price). `automation.effects` says what a missing one does: `auto` refuses, `suggest` refuses with `anyway: true` in the acknowledgement (`{ ok: false, error, anyway }`) and takes the same request with `anyway: true`, `manual` goes on and says it in `warning`. The GM may pass it in every mode. A consumed material leaves the sheet in the step that stores the event (`character.updated`), in `manual` never; where the attack or the healing could then not be rolled, it comes back. Not asked: a caster without a 5E sheet, a spell without a component line, `castFrom` `item` or `scroll`, `goesOn`, a later attack of a cast, a cast made as a reaction. The answer reaches the asker alone and names the spell's text, no item.

**Instant death (5E).** With the campaign rule `rules.instantDeath` on, damage that leaves a character at 0 hit points with at least its hit point maximum left over (temporary hit points and a form's taken first; at 0 already, all of it) fills its failed death saves where `automation.deathSaves` is `auto`: `character.hp.updated` carries it as any death save change, and a combat event says `killed`. A combat event's blow with `knockOut` that brings it to 0 leaves it stable instead (three successes), however hard. Otherwise nothing is written and the GMs alone are told by `effect.hook`.

**A creature reduced to 0 hit points (5E).** `character.hp.update` (a negative `delta`) and `token.damage` also take `attackerCharacterId`, the character whose hit it is: the GM may name any character of the campaign, a player only their own (otherwise `Attacker not found`). Damage that brings a creature with hit points to 0 then sends `creature.reducedToZero { attackerCharacterId, targetTokenId?, targetCharacterId?, targetName, hostile }` to the GM and the attacker's owner (`hostile`: a token marked hostile; a character is never hostile). A zone that follows its caster names the caster, and an effect's damage hook its source character. The attacker's kill hooks then act (a feature modifier `{ kind: 'kill', hook: { do: 'tempHp', amount, min?, hostile? } }`; SRD 5.1 Dark One's Blessing): the temporary hit points are taken unless the campaign's `automation.effectClock` is `manual`, kept where the attacker holds more, and said as `effect.hook` to the same members.

**A spell's range (5E).** A `combat.request` with a `spell` the campaign's library has is measured from the caster's token to each target, against the spell's range with what lengthens it (Distant Spell, a feature's own). `automation.effects` says what a target beyond it does: `auto` refuses a player, `suggest` refuses with `anyway: true` and `range: true` in the acknowledgement (`{ ok: false, error, anyway, range }`) and takes the same request with `beyondRange: true`, `manual` goes on and says it in `warning`. The GM is asked in the same way in `auto` and `suggest` and may pass it. `anyway: true` alone, the yes to another question, does not answer this one. Not measured: a range that is no distance (Self, Sight), a spell with an area, one that acts from a thing it made (Spiritual Weapon), the targets of Chain Lightning after the first, `goesOn`, and an attack made as a reaction. A target the asker is not sent is refused as one that is not there, without a word of its range.

**Control (Dominate Person).** `effect.apply` from the GM may carry `control: { controlledBy, returnsTo?, rounds?, endsOnDamage? }`: `controlledBy` is a player of the campaign or null for the DM, `returnsTo` who gets the creature back (a player, or null for the DM; left out, whoever controls it at the apply), `rounds` (1 to 14400) how long the control lasts on the effect's clock (left out, as long as the effect). A player's `control` is refused, and so is one on a creature another effect already controls. As the row comes into force, every token of the target (the token, or each token bound to the character) gets `controlledBy`, and loses its couplings, as a controller change by hand does. The tokens go back to `returnsTo` when the row ends by any path (End, its rounds, a rest, its concentration, a save), when its control's own rounds run out (counted as the row's own, on its clock token's turn start; ten a minute under `time.pass`), or on `effect.giveBack { id }` from the controller or the GM, answered `{ ok: true }` or `{ ok: false, error }`. The last two end the control alone and leave the effect in force. A token the GM has handed to someone else since keeps its new controller, and a `returnsTo` who is no longer a player gives it to the DM. With `endsOnDamage`, each hit on the target (`character.hp.update`, a turn hook's damage, `token.damage`, or hit points lowered on the token by hand) owes the effect's save again: its own save hook, else Wisdom against the source's spell save DC, rolled and told as a turn hook's save under the campaign's `automation.effects`; a success ends the effect. `effects.state` carries `control: { controlledBy, remainingRounds, endsOnDamage }` on such a row, with `returnsTo` for the GM alone, and `canGiveBack: true` for the controller and the GM. A token's controller is sent its stat block's actions, bonus actions and reactions as `statActions: [{ kind, name, description }]`, never the stat block.

**Summoned creatures (5E).** The GM marks a token with the spell that brought it (`summon` on the token routes, see the API documentation); there is no event of its own. The token leaves the map and the turn order when the caster's sheet no longer concentrates on that spell or concentrates on a newer cast of it, when the caster drops to 0 hit points (where `automation.concentration` is `auto`), when its rounds are over, or, for the conjuring spells, Find Familiar and Find Steed, when it drops to 0 hit points itself. Its rounds are an effect on the token that only the GM is sent (`effects.state`), counted as any effect's; the GM's `effect.end` on it ends the spell for that creature, and a player's is refused. Rounds that run out end the caster's concentration too. A creature of Conjure Elemental or Conjure Fey stays when the concentration is broken: `disposition` becomes `hostile` and `controlledBy` null, and it goes when its rounds are over. One of Animate Dead or Create Undead stays when its rounds are over, controlled by nobody. The GM is told of both, of a token that could not be changed, and of a check that failed, by `effect.hook { effect, text, tokenId? }` (no `tokenId` where the check failed before it knew the token). The table is sent `map.changed`, `initiative.state` and `effects.state`. Where no player is sent the token (hidden, or on a map that is not on the table) only the GM is told: `token:disappeared` or `token:appeared`, with the order and the effects.

**Death saves (5E).** A `character.hp.update` on a 5E character applies the death save rules as the campaign's `automation.deathSaves` says (left out, `auto`): damage at 0 hit points that gets past the temporary hit points is one failure (a stable character's successes start over; a dead one, at three failures, changes no more), and healing from 0, by a change or a typed `current`, resets both counters. In `auto` the counters are stored; in `suggest` nothing is stored and the change is proposed; in `manual` they are left alone and the outcome is only said, for the player to mark. `critical: true` with a `delta` of damage marks a critical hit: at 0 hit points two failures instead of one, in every mode (anything but `true` or `false` is refused; a typed `current` is never a hit). When the change touched the counters, `character.hp.updated` also carries `deathSaves` (the counters as stored) and `deathSave` (`proposed`, `reason` — `damage`, `critical` or `healed` —, `applied`, `dead`, `stable`, `mode`). `deathSave.roll` takes `characterId` and, for a d20 rolled by hand, `result` (a whole number from 1 to 20); without `result` the server rolls `1d20` and logs it as a public roll. A natural 1 is two failures, 2 to 9 one, 10 to 19 one success, and a natural 20 regains 1 hit point and resets both. The outcome goes to the campaign as `deathSave.result` (`d20`, `byHand`, `mode`, `proposed`, `applied`): in `auto` it is stored and also sent as `character.hp.updated`; in `suggest` it is proposed; in `manual` it is only reported, and the player marks the pips. A proposal (from a roll or a hit point change in `suggest`) is stored, so a restart keeps it, and never goes to the room: `deathSave.proposals` (`characterId`, `proposals`: each `id`, `d20` for a roll, `change`, `expiresAt`) goes to the character's owner and the GM whenever the open ones change, and to a socket that sends `deathSave.proposals.request` (`characterId`; the owner or the GM), which a prompt does on every join so it shows again after a reload. A sheet that changed the hit points itself over REST in `suggest` keeps what that proposes with `deathSave.propose` (`characterId`, `reason` `damage`, `critical` or `healed`; worked out again from the stored counters). `deathSave.accept` takes `characterId` and `proposalId` and applies that proposal, worked out again from the counters as they are; `deathSave.dismiss` (the same fields) declines it, dropped unapplied for everyone told; a proposal is used once and lapses after ten minutes. Both are for the character's owner or the GM (never a spectator), and a roll only for a 5E character at 0 hit points that is neither dead nor stable (otherwise `No death save: …`, and nothing is rolled). When the GM starts the fight, passes the turn or removes the acting combatant, and the turn falls to a token bound to such a character, `deathSave.prompt` (`characterId`, `tokenId`, `round`) goes to that character's owner and the GM, in every mode, and to nobody when the token is hidden from its owner or not on the table map. A `deathSave.roll` made on the character's own turn marks the turn: `initiative.state` then carries `deathSaveRolled: true` until the turn moves (kept with the stored order), so a page that works the prompt out from the order does not offer it twice. One save a turn: a second `deathSave.roll` in the same turn (another tab, the sheet's prompt and the table's) answers `error` (`The death save for this turn is already made`) and logs no roll. In a fight, a player's `deathSave.roll` while another creature has the turn answers `error` (`A death save is rolled on that character's turn`) and logs nothing, unless `deathSaves` is `manual`; the GM may roll it any time, and outside a fight every roll counts. A sheet save over REST that adds a success or a failure on the character's own turn marks the turn the same way. In the tracker, a 5E character's initiative roll takes the mode its conditions and exhaustion give (with `conditionsOnRolls` on `auto`).

**A creature's concentration (5E).** A creature with a stat block and no character keeps its concentration in `creatureState.concentration`: `{ spell, librarySpellId?, startedAt, holding?, round?, pendingSaves? }`, the GM's alone (`holding`, `readied` or `casting`: the spell is only held until it goes off, see "Spells held until they go off"). The GM's view (`creature.concentration`, null for none) leaves out `startedAt` and adds `effects` and `areas`, the ids of what it holds up when the view is made; the effect rows and areas themselves name the creature's token in `concentrationOf`, to the GM alone. It begins with a new cast of a concentration spell by `combat.request`, once for each cast that is accepted, and with an area placed for the creature (`area:add` with `concentrationOf`). By `automation.concentration`: `auto` ends the spell held before; `suggest` (the default) refuses the GM's cast while another spell is held, with `anyway: true`, and goes on when the request says `anyway`; `manual` leaves it to the GM (`concentration: { start }`). A player who controls the creature is not asked and gets the answer of any other cast; the spell held before ends, and the GM is told by `effect.hook`. `token.creature.update` takes `concentration`, sent alone: `{ start: { spell, librarySpellId? } }`, `{ end: true }` or `{ save: 'roll' | 'dismiss' }`. A player who goes on with a spell of such a creature (`goesOn`) is not told whether it runs: the request is accepted and counted, and the GM is told by `effect.hook` where it does not. An effect whose target's save waited is not put on once the creature no longer concentrates on that cast (not in `manual`), whoever made the cast. It ends, with all effects and areas it holds up, by the GM's hand, a failed save in `auto`, 0 hit points or an incapacitating condition in `auto` (else the GM is told), a long rest, and with its token. Damage by `token.damage`, a combat event, a zone, or hit points the GM lowers over REST notes a save owed as below. The server rolls it with the stat block's Constitution save, its traits, conditions and effects counted, as a secret roll the GMs alone are sent: by itself in `auto`, else on `{ save: 'roll' }`. `concentration.result` then goes to the GMs with `tokenId` and `mapId` in place of `characterId` (`total` null where a condition or an effect decided it without a roll).

**Concentration saves (5E).** Damage to a 5E character that concentrates, by `character.hp.update` or a sheet saved over REST with fewer hit points (temporary ones counted; a lowered maximum is no damage), notes a Constitution save owed on the sheet: `concentration.pendingSaves`, each `{ dc, damage }` with the DC 10 or half the damage, whichever is higher, oldest first, at most ten. A socket change that noted one also sends `character.updated`. Where players are shown lower current hit points than the stored ones (an effect hidden from them raises the maximum), a save that the GM or the app caused above 0 hit points carries `hidden: true`: the GM reads it whole, anyone else is sent `{ hidden: true }` in every copy of the sheet, and a sheet saved with that entry keeps the stored numbers. Damage that leaves 0 hit points counts what the players see lost, and is sent to all. The prompt is worked out from the sheet, so it shows on the table page, the play page and the sheet, after a reload too, until the save is rolled or dismissed. `concentration.roll` (`characterId`, `mode` `normal`, `advantage` or `disadvantage`, and `tokenId`, `mapId`, `secret` as `dice.roll` takes them; the owner or the GM) takes the oldest off under the row's lock and rolls it as the token's rolls go (a hidden token's is secret, an obscured one's masked; public otherwise) (`Constitution Save (Concentration)`, the d20 plus the sheet's Constitution save); a second request that finds none does nothing, so two pages asking at once roll once. In the campaign's `automation.concentration` `auto` a failure ends the concentration and the effects that hang on it; in `suggest` (the default) and `manual` the player decides. `concentration.result` (`characterId`, `spell`, `dc`, `damage`, `total`, `passed`, `ended`) goes to the owner and the GM alone, with `character.updated`. A `hidden` save is judged by its stored DC: its result goes to the owner without `dc` and `damage`, and its roll is labelled `Concentration` without the DC. A save the GM rolls in secret reads to everybody else as one the GM dismissed: `concentration.result` goes to the GMs alone, and a failure ends nothing by itself, in `auto` too. It stays in `pendingSaves` with `total: null` in the GM's copy of the sheet alone, offered until the GM ends the concentration or dismisses it, holds up no held spell, and a sheet saved by a player keeps it while it concentrates on the same. One its player rolls in secret carries `own: true` beside it and is in their copy too, and in no other reader's. `concentration.dismiss` (`characterId`; the owner or the GM) takes the oldest off unrolled. In `auto` the owner's page asks for the roll as soon as it shows the save; the GM's table page never does.

**Traits that act by themselves (5E).** No event of their own. As a turn begins in a fight, each living stat block creature with a trait such as Stench, within its feet of the creature whose turn it is, asks that creature's save as a zone does (`area.damage` and `effect.hook` to the GMs, the save as a roll, the condition in `effects.state`), by `automation.effects`. Death Burst does the same over the creatures near when a hit takes its token to 0 hit points and does not knock it out, in `auto`; in `suggest` and `manual` the GMs get one `effect.hook` line and roll by hand. Hit points the GM types set nothing off. A petrifying gaze, a trait whose text sets a condition for the save, and anything of a hidden creature, or of one that a member who is sent the saving creature is not sent whole, is only an `effect.hook` line to the GMs. What players read is named after the condition (`Poisoned`), or `Explosion` for damage alone, never after the trait or its creature. A success that makes a creature immune for 24 hours is a GM-only effect on it.

**What a charm or a fear comes from (5E).** The source is that of the effect row that gives Charmed or Frightened. For a condition ticked by hand the GM names it with `condition.source { tokenId, condition: 'charmed' | 'frightened', sourceTokenId }` (another token of the same map, null to clear it), answered `{ ok: true }` or `{ ok: false, error }`. It is kept as a DM-only effect with no modifier (source `Set by the DM`), which only the GMs are sent in `effects.state` and which ends with the condition. With `automation.conditionsOnRolls` `auto`, a player's `combat.request` (an attack, a save, a harmful spell) or `contest.start` against the creature's charmer is refused; in `suggest` its answer carries a `warning`; the GM's answer carries one in both. A `check.roll` with a Charisma skill that names the charmed creature as `targetTokenId` lists the charmer's advantage as a conditional reason and does not count it. The disadvantage of fear counts on the checks and attacks the server rolls while the source is in the creature's line of sight. What a player may not know (a source they are not sent, a DM-only condition or effect) changes nothing for them and is told to the GMs in an `effect.hook`. A source whose token is removed counts as none.

**Conditions that follow by themselves (5E).** A character whose own hit points fall to 0, by any path, becomes unconscious and prone (`character.updated`, and its tokens' conditions), with an effect `At 0 hit points` in `effects.state` that remembers whether that Unconscious is its own: the first hit points back end it and take that Unconscious off, never one set by hand or given by another effect, and Prone stays. Not while `automation.effects` is `manual`, nor for a character that is dead; for a sheet not every member reads, only the GM is told (`effect.hook`), to set the conditions by hand. A creature that is incapacitated (that condition, or paralyzed, petrified, stunned or unconscious), at 0 hit points or dead loses its concentration, a token's without a sheet too: ended in `automation.concentration` `auto`; in `suggest` and `manual` the owner and the GM are told once (`effect.hook`), the GM alone with the reason. No concentration save is owed for damage that leaves 0 hit points, and those still open go. The grapples it holds end in every mode. It takes no action, bonus action or reaction and starts no contest: a player's `economy.use`, `contest.start`, `combat.request` and `area.move` are refused with the reason (`Stunned: no actions`; `It cannot act now` where only the GM knows of it) and `economy.equip` marks nothing and says it in `warning`; the GM is not refused, and the answers to `economy.use`, `economy.equip`, `contest.start` and `combat.request` carry `warning`. Standing up is no action, and fails on the speed of 0 that paralyzed, petrified, stunned and unconscious creatures have. A petrified creature takes half of all typed damage and none of poison; a poison or disease already in it stands still (its rounds do not count down, and `affliction.advance` changes nothing and says so) until the petrification ends, and an effect cannot make it poisoned.

**A character sheet in `character.updated` is sent as each member may read it.** The event goes to the character's campaign after a sheet save over REST and after `character.hitdice.spend`. A save that changes the picture of the character's tokens on another campaign's maps sends that campaign `character.updated` with only `characterId` and `tokensChanged: true`, and no sheet. A Horror d100 sheet's top-level `notes` (GM's Notes) is in the copy sent to the campaign's GM, always (an empty string when nothing is written), and left out of everyone else's, the character's owner included. The same rule applies to the REST reads; see `Character.data` in `API_DOCUMENTATION.yaml`.

**A token whose name is hidden does not name its sheet either.** To everyone but its controller, the owner of that sheet and the GM such a token goes with `characterId: null`, and to everyone but its controller and the GM with an empty `name`, on the map, in `token:appeared` and in `initiative.state`, and no other event puts the id or the name of its sheet beside it: `combat.event` leaves `characterId` out of that creature, a row of `effects.state` names the token instead of the sheet, a roll of a fight and the save against an area, a running effect or a disease go under "Unknown creature", and `creature.reducedToZero` carries `targetTokenId` alone. Hit points a reader is shown on that token go with it: `hp`, with `showHpBar: true`, and after each change of the sheet's the map again (`map.changed`) to who is shown them; `character.hp.updated` goes only to who may know the sheet by another way (a player character's is everyone's), and not because such a token itself changed or left; `character.updated { tokensChanged: true }` then carries no `characterId`.

**Walls and lights stay near their map.** `wall:add`, the GM's `wall:update`, `walls:replace`, `light:add`, `light:update` and `lights:replace` answer `error` and store nothing for a wall end or light more than 250,000 pixels from the map's corner either way, or more than 500 of the map's grid squares outside its edges. A wall or light already stored outside the second bound, before it existed, is kept when sent back with the same id and position (both ends, for a wall), whatever its other fields say, so a list holding one still saves. The REST wall and light routes apply the same bounds. Ids are unique within a map's list: `wall:add` and `light:add` answer `error` for an id already on the map, and `walls:replace` and `lights:replace` for a list that repeats one.

**A locked door and a light that is off are the GM's.** Every member who may read a map is sent all of its walls, since a browser works out its own sight from them, but anyone other than the GM is sent a door of type `door-locked` as `door-closed`, and only the lights whose `enabled` is true. This holds on every path: `walls:replaced` and `lights:replaced` (the answers to `walls:request` and `lights:request`, and the bulk edits), `wall:added`, `wall:updated`, `light:added`, the map in `map.changed`, and the REST reads. A light the GM turns on reaches the others as `light:added`, one turned off as `light:removed`, and one added while off, changed while it stays off, or deleted while off reaches them not at all. Nor does a `wall:updated` that would leave their copy as it was, such as a closed door locked or unlocked, on the socket or the REST route. Nor do `walls:replaced` and `lights:replaced` from a bulk edit (`walls:replace`, `lights:replace`, or the REST `PUT` of either list) that leaves the list they are sent as it was, in the same order: closed doors locked or unlocked, or only lights that are off added, changed or removed. The GM is sent the event, with its `opId`, either way. On a lit map none of these is followed by `map.changed` for them. A player's `wall:update` refused because the door is locked or out of their sight, or because the segment is not a door, is answered with `error` and then a `wall:updated` carrying the segment as that player may see it and no `opId`, so a page that drew the door open puts it back.

**A player opens or closes only a door they can see.** A player's `wall:update` is a door toggle and nothing else: the segment must be a door (`Players may only toggle doors`), on a lit map one of their tokens must see its middle, by the visibility rule nudged 2 px toward each token as the client's door filter does (`You cannot see that door`, asked before whether it is locked, so a door in the dark tells nothing), under manual fog a square revealed to them must lie beside its middle (`utils/doorFog.ts`, shared byte for byte with the client's door filter; the same `You cannot see that door`, also asked before the lock), and it must not be locked (`That door is locked`). The player's sight is worked out before the map's lock is taken, and the door is judged as it stands under the lock: one the GM moved out of that sight or locked in the meantime is refused. Each of those refusals answers `error`, then `wall:updated` with the door as that player may see it and no `opId`. A segment that is not on the map answers `Wall segment not found`, and a map the player may not read `Map not found`, with no `wall:updated`. A spectator's toggle answers `Spectators cannot open or close doors`. On a map with neither dynamic lighting nor manual fog a player may toggle any unlocked door.

**Door locks, Arcane Lock and Knock.** A door's wall segment may carry, besides its type: `lockDc` (1 to 30: the DC to pick or force its lock), `arcaneLock` (true while Arcane Lock holds it), `lockPasses` (up to 20 ids, character ids or token ids: the caster and the creatures they named) and `lockSuppressedRounds` (1 to 100: Knock's 10 minutes left). The GM sets them with `wall:add`, `wall:update`, `walls:replace` and the REST wall routes; anyone else is sent a wall without any of the four, and a locked door as a closed one. Put on (from off) a `door-closed` door not under Knock, `arcaneLock` stores it as `door-locked` on every one of those paths; on an open door it waits for a player to shut it. A player opens a `door-locked` door only where an Arcane Lock that is not suppressed holds it and they control a token on the map that is, or is the character of, one of `lockPasses`. A player who shuts a door an Arcane Lock holds stores it as `door-locked`; the GM's write is stored as sent. A player's `token.move.end` or REST token move whose straight line from the token's centre to where it would stand crosses a `door-locked` door is refused and put back, unless a drag was carried round it; the GM's is not (`token.move.end`, Walls and locked doors). `door.knock` (`mapId`, `doorId`; the GM alone, until a cast flow exists: anyone else is refused `Only the DM can cast Knock on a door; ask them to`, whatever the door, so no answer tells a player whether a door is locked) casts Knock: a door an Arcane Lock holds is unlocked (`door-closed`) with `lockSuppressedRounds` 100, any other `door-locked` door is unlocked, and a door nothing holds shut is refused `That door is not locked`. It answers `{ ok: true, suppressed }` and sends `wall:updated` as a GM's `wall:update` does; the door is not opened, so no glyph on it fires. The rounds count down a round as the initiative round wraps and ten a minute of time passed (`time.pass`); at 0 the field goes and a closed door is locked again.

**An edit that changes nothing is not passed on.** `wall:remove` of an id the map does not have answers `error` with `Wall segment not found` and writes nothing, as the REST route answers 404. A `light:update` that sets a light to the values it already has is stored and echoed to the GM, and anyone else is sent nothing, nor the map again.

**Wall and light edits carry an operation id.** `wall:add`, `wall:remove`, `wall:update`, `walls:replace`, `light:add`, `light:remove`, `light:update` and `lights:replace` take an optional `opId`, a string of 1 to 64 letters, digits, dashes and underscores (the web client sends a random UUID). The broadcast that follows (`wall:added`, `wall:removed`, `wall:updated`, `walls:replaced`, `light:added`, `light:removed`, `light:updated`, `lights:replaced`) carries the same `opId`, to every recipient. The sending page has already drawn its own change, so it skips an event carrying an id it sent and applies every other one; that is how the GM's page sees a player's door toggle without undoing its own newer edits. An edit sent without an `opId`, or with anything else in that field, is stored and broadcast without one, so a client that never sends ids sees no difference. The REST wall and light routes and the answers to `walls:request` and `lights:request` carry no `opId`, so they are never anyone's own echo. Each of these edits, and `fog:operation`, reads and writes the map's stored list (or fog grid) under the map's lock, so edits sent together, such as the remove and adds of a door placed on a wall, apply one after another and none is lost.

**The edits that add walls and lights can be answered.** `wall:add`, `walls:replace` and `light:add` take an acknowledgement function as their last argument and answer it once: `{ ok: true }` once the edit is stored, or `{ ok: false, error }` with the refusal (`Maximum 5000 wall segments per map`, `Maximum 200 light sources per map`, `Map not found`, a wall or light outside the map, a field that does not validate, `Only GMs can add wall segments`, and the rest), and send no `error` event for it. One past the edit ceiling below is answered `{ ok: false, error: "Too many wall and light edits at once. Wait a moment, then try again." }`, where it is dropped silently without one. Without one, a refusal is an `error` event, as before. The web client sends these three with one, and takes back a wall, a light or a list of walls it drew whose answer is a refusal, unless a later `walls:replace` it sent, which carried the change, is stored.

**Initiative** is kept in memory per campaign and sent as `initiative.state` to each member as they may see it. The GM's controls are REST routes too (`/api/campaigns/:campaignId/initiative`, see docs/API_REFERENCE.md), which act on the same order and start the same sends, so a turn passed over REST and one passed over the socket follow each other. The GM gets every combatant with its token as it is now; a player gets only the combatants the role filter keeps for them (a hidden token, one on the other plane, or one on a map the campaign is not showing, is absent, and the turn pointer with it; the lighting rule is not applied, so a combatant out of their sight on a lit or fogged map is still listed), with the name, portrait, hit points and character exactly as that token is sent to them, so a creature's hit points appear only once its bar is on or they control the token; in their place a combatant at 0 hit points or fewer carries `down: true`, as its token does (never for one masked as obscured). Each combatant carries `characterId`, its token's character, or `null` for a token bound to none. A member who is not the GM is sent it only where the map sends them that token: on a lit map, a combatant out of their sight is listed with `characterId` `null`, and a spectator, who sees from no token there, gets `null` on every one; an obscured token's is `null` for everyone but its controller and the GM, as its name is. The tracker opens that character's sheet from it, through `GET /api/characters/:id` and its own read rule, whatever map the token is on; `form` names the form a combatant has taken: a character's (Wild Shape, Polymorph) to whoever reads its sheet whole and is sent its `characterId` here, a creature's (Shapechanger) to the GM alone; a GM's entry for a token since deleted keeps the character it had when it joined. The order is sent again whenever a token in it changes, over REST or a spirit-plane toggle, so the tracker follows the token, and whenever a member's view of it can change: a map switch, a plane crossing through any token of theirs, a role change, or a bound character's new picture; a deleted token or map leaves the order. A send that a later send to the campaign overtakes is dropped, whether the later one was started by a change to the order or by a change to a combatant's token (its hit points, or hiding it), so the newest state always arrives last. Of a send to everyone a member who is not a GM hears only where their copy differs from the one they were last sent, so nothing tells them that something happened to a combatant they are not sent; `initiative.request_state` is always answered. An `initiative.roll` that throws dice is stored in the dice history like any roll, and its `dice.rolled` entry carries the stored `id`. When every member who is not a GM is sent the token (it is visible, on the material plane and on the map the campaign is showing) the roll is public and goes to everyone; otherwise it is stored and sent as a secret roll: `dice.rolled` with `secret: true` to the roller's sockets, `dice.rolled.secret` to every other GM's. The server names it: an obscured token as "Unknown creature", in the history and for everyone but the roller, whose copy carries the token's name; the `characterName` a client sends along is not used. No entry is made when no dice are thrown, as for a Horror d100 character, whose initiative is their Dexterity. A player rolls once for a token each time it joins the order: another roll is refused with `You have rolled initiative for this fight already. Ask your DM to change it.`, until the token leaves the order or the fight ends. Nor does a player roll for a combatant that has a value already: `That combatant has an initiative already. Ask your DM to change it.` Under side initiative an untyped roll for one that has its side's value is let through, throws no dice and keeps that value. Where `automation.dice` is `table`, `initiative.roll` may carry `typed: { total, natural? }`, the total rolled with real dice (a whole number from -20 to 99): the same checks hold, a combatant that has a value already is refused, no dice are thrown and the log says `typed`. A roll for a token deleted while it was worked out is refused with `Token not found` and adds nothing to the order. A token bound to a character rolls from that character's sheet only when the character belongs to the campaign the roll is made in. The server chooses what is rolled, in `utils/rules/initiative.ts`: a 5E sheet rolls `1d20` plus its initiative modifier, or `2d20kh1` plus it when `initiativeAdvantage` is true and the sheet has no exhaustion level and no `poisoned` or `exhausted` condition; a Fantasy d20 sheet `1d20` plus the stat it names; a Horror d100 sheet throws no dice and takes its DEX. A token with no such sheet in a 5E campaign rolls from its stat block's Dexterity, unless the stat block names another `gameSystem`. Anything else rolls the `expression` the GM sent, or `1d20`; a player's `expression` is never used.

**Initiative for a group.** `initiative.rollGroup { mapId, tokenIds, unsetOnly? }` (GM only, 1 to 100 token ids, one named twice counts once) rolls for tokens of one map. `unsetOnly: true` leaves alone who has a value by then, and is answered `ok` with no roll where all have. Tokens without a character, of the same library creature (`creatureTemplateId`) and with the same dice (modifier and advantage or disadvantage) share one roll; every other token rolls alone, as `initiative.roll` does, and so does an obscured or name-hidden one, which the value of a named creature beside it would tell. A creature whose dice a condition players are not sent has changed shares a roll only with its like. A token no longer on the map is left out; where none is left the request is refused. Answered `{ ok: true, rolls: [{ tokenIds, value }] }` or `{ ok: false, error }`. A group stands side by side in the order, where its first member that every player is sent would stand (without one, at its first member), and each creature keeps a turn of its own. Members are sent `initiative.state` once, and the log as after single rolls: one `dice.rolled` a roll, named for the first member that every player is sent and that is neither obscured nor name-hidden, without a count. A roll with no such member is a secret one. Only a GM's copy says how many rolled together, in `realName` ("Wolf x3"). A stat block creature's roll, here and in `initiative.roll`, counts its token's conditions where `automation.conditionsOnRolls` is `auto`; where a condition that players are not sent changes the dice (one only the GM sees, or any of an obscured token), the roll is a secret one, and a player's own roll for a creature leaves out what only the GM sees. The order is sent before the secret rolls.

**Players asked for initiative.** Before a fight starts the GM can have every player asked to roll (`services/initiativeAsks.ts`): with `encounter.start` (below), or with `initiative.ask.all {}` (GM only) for the combatants already in the order. The latter answers `{ ok: true, asked, unasked }`, both lists of token ids without a value: those whose player is asked now, and those nobody can be asked for (no player controls the token, it is hidden, or it stands on another map), which are the GM's to roll. Refused with `Combat has started already`, and with nobody in the order. A combatant that has a value is not asked for. One whose player rolled and whose value the GM took away is, and may be rolled for once more. An ask sent while a player's roll is being worked out does not allow a second one.

- `initiative.ask` `{ tokens: [{ tokenId, mapId, bonus? }] }`, to each player: every creature of theirs that still has to roll, the whole list each time. An empty list closes the card. `bonus` is what is added to its d20, for a roll with real dice: worked out as that player's own roll is, without an aura from a creature not every player is sent, and left out where nothing is rolled (a fixed score). Nothing else of a stat block is sent. The player answers with `initiative.roll { tokenId, mapId }` for each, with `typed` for real dice. Only a token that player's `initiative.state` lists is named, and a spectator is sent none.
- `initiative.missing` `{ tokens: [{ tokenId, mapId, name, userIds }] }`, to the GMs alone: everyone asked who has not rolled, an empty list once nobody is left. `userIds` are the members who may roll for it, online or not; empty where nobody can any more (the token was hidden since, say).

Both are sent after `initiative.state`, and to a socket only when they changed for it. An ask closes by itself once its combatant has a value (the player rolled, or the GM rolled or typed one), leaves the order, or the fight starts or is ended. `initiative.request_state` is answered with `initiative.state` and then with what is open, so a page has its card again after a reload or a reconnect. Asks are stored with the order and stand after a restart of the server.

**Encounters (5E).** While a session runs, the table's map has dynamic lighting and `automation.encounters` is not `off`, the GMs are told when a hostile creature and the party come into each other's sight (`services/encounters.ts`). The server looks a quarter of a second after anything was written to that map (a token put down, added, shown or hidden, a door, a wall, a light, an area), once for all that was written meanwhile, so no answer waits for it. Creatures are tokens of the hostile side, hidden by the GM or not; characters are players' tokens and creatures a player controls. Objects and neutral or friendly creatures never count. Each side sees with its own senses, through walls, doors, light, magical darkness and fog, as the server judges an attack; an unconscious, petrified or blinded one sees nobody, a creature at 0 hit points and a dead character are left out, an invisible one is seen by who perceives it, and one with a standing Stealth total (`stealth.roll`) by who notices it, as `stealth.compare` tells. No other member is sent anything, in any form, of any of this.

`encounter.spotted`, to the GMs alone, is the whole open encounter each time; there is one at most in a campaign:

| Field | Type | Meaning |
|---|---|---|
| `encounterId` | string | the same while the encounter is open; a later event with it replaces the earlier one |
| `mapId` | string | the map the table is on |
| `pairs[].creature` | `{ tokenId, name, hidden, underFog? }` | the hostile creature; `hidden`: the GM keeps its token from the players; `underFog: true`: the painted fog does, though the token is not hidden |
| `pairs[].character` | `{ tokenId, name }` | the player's creature |
| `pairs[].creatureSees`, `pairs[].characterSees` | boolean | who sees whom; at least one is true |
| `pairs[].distanceFt` | number | feet between the two as they met |
| `pairs[].isNew` | boolean | told for the first time in this event; false for pairs told before, and for all when the event is sent again |
| `duringFight` | `true` | a fight runs and the creatures are not in it (below); left out otherwise |
| `surprise` | `{ surprised, unknown, byHearingOnly?, reasons? }` | as `surprise.suggest` answers, for exactly the tokens in `pairs`: token ids, and in `reasons` the scene's conditions and the travel pace counted, by their labels |
| `surpriseWhy[]` | `{ tokenId, surprised, reason, opponents }` | why each of those tokens is surprised or not (`surprised` null: unknown); empty under the 2024 surprise rule, where nobody is marked |
| `surpriseWhy[].reason` | string | `nobodySneaks`: nobody on the other side sneaks; `notAllSneak`: some do, and one that does not is noticed; `noticed`: all do, and at least one is noticed; `noneNoticed`; `unaware`: unconscious, petrified or asleep (`rest.night`); `alert`: a feature keeps it from being surprised; `unknown`: no passive Perception to judge by |
| `surpriseWhy[].opponents[]` | `{ tokenId, total, passive, unaware?, byHearingOnly?, notices }` | each creature of the other side: its Stealth `total` (null: it does not sneak) against this token's `passive` Perception, and whether this token `notices` it, in the words of `stealth.compare` |

A pair is told once, and again only after neither saw the other when the server looked, after a fight started or ended, after the table went to another map, or after `encounter.reset`. A pair already in the order together is not told. Pairs keep the distance and sight they were told with. Whoever is deleted or moved to another map leaves the open encounter, which is sent again without them, `surprise` and `surpriseWhy` judged anew. A GM's `initiative.request_state` is answered with the open encounter too. It is kept in memory: after a restart of the server those in sight are told once more.

`encounter.near { encounterId, mapId, groups: [{ creatures, nearestFt, isNew }] }`, to the GMs alone, comes before that, so that the party can be asked for Stealth in time (`stealth.ask.party`). The same look tells it where hostile creatures are within 60 feet of a player's character, no creature of either side sees one of the other, no encounter is open and nobody of the party has a standing Stealth total. Hostile creatures no more than 30 feet apart are one group and named together (`creatures` as `pairs[].creature` above); the dead and those in the order already are left out. A group is told once, and again only after all of it was farther than 90 feet when the server looked, or by what tells a pair again; one nobody was told of or saw is still told later. While the hint is open it is sent again as its members change: whoever joins a group of it is named with it (`isNew` true for that group), and whoever is deleted, dead or that far leaves it. It closes with the last. It is the whole open hint each time and takes the place of an encounter: one of the two is open at most, `encounter.dismiss`, `encounter.reset` and a GM's `initiative.request_state` work on it as on an encounter, and it closes with `encounter.closed`. `automation.encountersNear: 'off'` switches it off alone; it is off wherever `automation.encounters` is.

`encounter.attack { mapId, attacker: { tokenId, name }, target: { tokenId, name }, surprise, surpriseWhy }`, to the GMs alone: an attack, a grapple or a shove was made while no fight runs, by whomever. `encounter.start` takes the two as `tokenIds` and `surprise.surprised` as `surprised`; both are of the two alone, as in `encounter.spotted`. Where the attacker was hiding, its total no longer hides it, but still counts for `surprise.suggest` and `surpriseWhy` against those who did not notice it then: of the target's group (creatures no more than 30 feet apart) and of whoever no wall keeps from seeing the attacker. To anyone else, and to who comes later, it does not hide. That holds until the fight starts, the table goes to another map, the GM clears it or the creature hides anew.

`encounter.closed` `{ encounterId, reason }`, to the GMs alone: no longer open, in every tab. `reason` is `spotted` (a hint gave way to an encounter), `sneaking` (one of the party hides, a hint alone), `gone` (nobody of a hint is left near, or none of an encounter's pairs is on the map any more), `dismissed`, `reset`, `started` (by `encounter.start` or `initiative.start`), `joined` (`encounter.join`, or the GM added them by hand, in a running fight), `ended` (`initiative.end`), `map` (the table went to another one), `session` (the session ended; a pause keeps it) or `off` (the setting).

**A second group during a fight (5E).** While a fight runs the same look tells of hostile creatures on the table's map that are not in the order: `encounter.spotted` with `duringFight: true`, once for each creature, as the first of the party sees it or is seen by it. Those in sight as the fight starts were left out of it by the GM and are not told; `encounter.reset` has them told all the same. `surprise` and `surpriseWhy` name the newcomers alone, judged against everyone in the order on that map. There is no `encounter.near` in a fight.

- `encounter.join { mapId, tokenIds, show?, surprised? }` (GM only, only while a fight runs) → as `encounter.start` answers: the creatures not in the order are shown where `show` names them, join it, are marked where `surprised` names them and are rolled for. One in the order already is left as it is and named in `failed`, so nobody who fights is marked. No player is asked: a player's creature is named in `failed` (`roll`) and rolled for in the tracker. `asked` is empty.
- `encounter.dismiss { encounterId }` (GM only) → `{ ok: true, dismissed }`; `dismissed` is false where that encounter is not open any more.
- `encounter.reset {}` (GM only) → `{ ok: true }`: all that was told is forgotten and the map looked at anew.
- `encounter.start { mapId, tokenIds, show?, surprised? }` (GM only) makes the fight ready; `initiative.start` then begins it. `tokenIds` (1 to 100) are the creatures and characters that join, `show` those of them shown to the players first, `surprised` those marked, which `initiative.start` keeps when it is sent without a `surprised` of its own. In this order: the hidden tokens are shown in one write, all join the order, the players of those that have one are asked (`initiative.ask`), and the others without a value are rolled for as `initiative.rollGroup` does, a hidden creature's roll in secret. Nobody who has a value is rolled for again.

It answers `{ ok: true, mapId, shown, added, surprised, rolls, asked, failed }`: `shown`, `added`, `surprised` and `asked` are token ids, `added` without those in the order before, `rolls` is `[{ tokenIds, value }]`, and `failed` is `[{ step, tokenIds, error }]`, empty when all went well. `step` is `show`, `add`, `surprise`, `ask` or `roll`; a part that failed did not happen for the tokens named, and the others did. So a token gone from the map is named under `add`, one still under the painted fog under `show`, and marks under the 2024 surprise rule under `surprise`. Nothing at all is done where the request is refused (`{ ok: false, error }`): a fight runs, the map is not the one the table is on, none of the tokens is there, some are gone and no opponent is left among the others and the order, or another start is under way. Where nobody came into the order (the `add` part failed, or the fight was started meanwhile) the parts after it are left out and the encounter stays open. A value the GM sets while the group is rolled stands, and that creature is in no `rolls`.

**Chases (5E).** Some flee, others follow. The server keeps the distance of each pair, whose turn it is and what sprinting costs (`services/chase.ts`; one chase a campaign, stored in `Campaign.chase`, so it outlives a reload and a restart). `chase.state { chase }` carries the whole of it after every change and answers `chase.request_state`, which a page sends as it joins; `chase` is null for none.

| Field of `chase` | To | |
|---|---|---|
| `id`, `round` | all | |
| `linked` | all | `true` while the initiative tracker's fight gives the turns |
| `currentId` | all | the participant whose turn it is; null while somebody acts whom the reader does not know of, or who has no part in the chase |
| `turnId` | the GMs; a player on the turn of a creature of theirs | what `chase.move`, `chase.search` and `chase.endTurn` name |
| `participants[]` | all, as far as they know of them | in their order: `{ id, side, name, state }` with `side` `flees` or `follows` and `state` `in`, `escaped`, `caught`, `gaveUp`, `split` or `out`; `tokenId` where the reader is sent the token, `complication` while something is in its way and the reader sees it |
| `participants[].speed`, `speeds`, `turn`, `freeSprints`, `sprints`, `exhaustion`, `initiative` | the GMs; a player of their own creatures (`mine`), with `feetLeft` and `owed` | `speed` is `{ kind, feet, byHand? }`, `speeds` what the sheet or stat block gives by kind, `turn` `{ moved, sprints, lost, acted?, bonus? }`, `exhaustion` the levels this chase brought, `owed` how many Constitution checks the turn owes as it ends |
| `participants[].characterId`, `shown`, `knownTo`, `masked`, `sight`, `edge`, `searched`, `note` | the GMs | the DM's words (below); of a player's own hunter `searched` is `true` |
| `distances[]` | all, between two the reader sees | `{ flees, follows, feet }`, by participant ids |
| `undo` | the GMs `{ what, stepsLeft }` or null; a player `true` | the step `chase.undo` takes back |
| `stepsLeft` | the GMs | how many steps were made and not taken back: a GM's event that names it does nothing once another step was made, so a second press is refused |
| `steps[]`, `tableId`, `note`, `over`, `owed` | the GMs | what waits (below), the table of complications, the DM's note, whether nobody flees or nobody follows any more |

*Who is known.* The DM's word (`shown`) decides where there is one. Without it a player knows a player's character, and a creature from when they are first sent its token until the GM hides it or it is gone; anybody else without a token is the GMs' alone, and a name its token hid stays hidden. A distance needs both creatures in sight: on the scene shown, or without a token and not out of sight by the DM's word. A player who knows of nobody in a chase is told of none, and no one but a GM is sent a state that says what they have already.

*A turn.* `chase.move` goes `feet`, or all that is left. `sprint` adds the speed once more and uses the action (`bonus`: the bonus action, once a turn); beside a fight it is the Dash of `economy.use`, with its refusals. 3 + the Constitution modifier sprints are free, at least 1. Each one after that asks for a DC 10 Constitution check as the turn ends: a failure is a level of exhaustion, on the sheet too (`chaseExhaustion` counts those, and a rest takes them off), and a creature at level 5 is `out`. A creature immune to exhaustion makes none. One that flees moves away from every hunter, a hunter nearer to everyone that flees, never below 0. Tokens moved on the map change no distance: `chase.edit { fromMap: true }` measures anew. Two in the chase beside a fight are offered no opportunity attack on each other.

*Something in the way.* As a turn ends, the die of the chase's table is rolled for the next in order. It is a random table of the campaign's whose rows may have `gives.hindrance: { check?, feet? }`; the row's `damage` and `effects` are then a failure's too, and a row without a check costs them at once. `town` and `wild` are the app's two, added to the campaign as they are first chosen and the DM's to change.

*Getting away.* As a round ends, each that flees and is out of sight of every hunter rolls Stealth and gets away with more than their highest passive Perception, or the total of one that searched (`chase.search`). Out of sight is what the DM says (`sight`), else what a map with dynamic lighting shows where it has all of them; without either a creature is in sight. `edge` is the DM's advantage or disadvantage on that roll.

*How far the app goes* is `automation.standardActions`. `auto` rolls and applies all of it; where the campaign's dice are rolled at the table, it asks for each. `suggest` asks the creature's player by a `check.prompt` of its own (`check.answer` takes real dice as ever), and everything that comes of a roll waits for the DM. `manual` keeps the order, the distances and the count of the sprints, and asks for nothing. What waits is a step, `{ id, kind, for, … }`:

| `kind` | Waits for |
|---|---|
| `sprint`, `escape` | the check, asked by request `requestId` with `dc`; `against` says what each hunter notices by |
| `complication` | the DM's `chase.complication` for `for` |
| `hazard` | with `coming`, the DM to let it be met (`chase.settle { ask: true }`); then its `check`, with what is in the way as `text` in `check.prompt` and `check.state` |
| `outcome` | the DM's `chase.settle` with `apply` or `skip`: `cost` is `{ exhaustion?, feet?, damage?, effects?, end? }` |

| Client event | By | Payload | Answer beside `ok` |
|---|---|---|---|
| `chase.start` | GM | `{ participants, distance?, distances?, table?, note? }`, a participant being `{ tokenId \| characterId, side, speed?, initiative?, shown? }` | `id` |
| `chase.add` | GM | `{ participants, distance?, distances? }` | |
| `chase.remove`, `chase.escape` | GM | `{ participantId }` | |
| `chase.edit` | GM | `{ participantId?, patch?, distances?, fromMap?, table?, note? }`; `patch` is `{ state?, speed?, initiative?, freeSprints?, sprints?, lost?, shown?, sight?, edge?, note? }`, null taking back `speed`, `shown`, `sight` or `edge` | |
| `chase.complication` | GM | `{ participantId?, total? }`, `total` what the table's die showed | `text`, `roll`, `stepId` |
| `chase.settle` | GM | `{ stepId }` and one of `skip`, `ask`, `passed`, `total`, `apply: { exhaustion?, feet?, damage?, effects? }` | |
| `chase.end` | GM | `{ fight? }` | `started`, `without` |
| `chase.move` | GM, its player | `{ participantId, turnId, feet?, sprint?, bonus? }` | `feet`, `feetLeft`, `warning?` |
| `chase.endTurn` | GM, its player | `{ turnId, typed?, skipCards? }`, `typed` the Constitution total of real dice, not beside a fight | `advanced` |
| `chase.search` | GM, its player | `{ participantId, turnId, typed? }` | `total` |
| `chase.initiative` | GM, its player once | `{ participantId, typed? }` | `total` |
| `chase.undo` | GM; a player for a move of theirs that nothing followed | | `undone`, `warning?` |

Each but `chase.start` and `chase.endTurn` takes a GM's `stepsLeft`. Anybody but a GM has one answer to a request that is not theirs to make, whether a chase runs or not.

`distances` name each creature by the token or sheet it joins with, or by its participant id once it runs. A pair without one is measured where both stand on one map, and takes `distance` elsewhere; with neither the request is refused and names the pair.

*Beside a fight.* Started while a fight runs, the chase takes its order, and everybody in it must be in that order. A turn passed in the tracker passes here, and **Previous turn** takes back what happened in the chase since: a check whose answer that took back is asked again, and what could not be taken back reaches the DMs as an `effect.hook` with `effect: "Chase"`. To a turn from before the chase only the marker moves, and nothing comes a second time on the way forward, as long as the turn the chase had come to is still to come: once its creature is out of the order, or stands before the one that acts, each turn passes here again. `chase.endTurn` and `chase.undo` do the same there. Once the fight ends the chase goes on by itself. `chase.end { fight: true }` without a fight puts those still in it, or caught, into the initiative order as they stood and starts the fight; `started` is false where somebody has no initiative yet, and `without` names those with no token.

*Back.* The last 30 steps can be taken back, with the exhaustion, hit points and effects they brought. Rolls stay in the log.

The campaign's `rules` change parts of it: `chaseComplications` (`turn`, `round`, `off`), `chaseExhaustionRest` (`short`, `long`) and `chaseOpportunityAttacks`. A chase stays with its table: an archive carries none.

**Movement and flight (5E).** While `automation.movement` is on, `initiative.state` carries each combatant's `economy.budgetFt` (the feet it may move this turn) and `economy.walkFt` (its walking speed before Dash, half of which standing up costs), and `economy.strides: true` for a creature whom nonmagical difficult terrain costs no extra movement (Land's Stride), `economy.nimble: true` for one that may pass through the space of any larger creature (Halfling Nimbleness), to the GM and the token's player alone; null for an unknown speed. A creature with a flying speed and an elevation above 0 that falls prone, has speed 0, cannot move or loses that speed is told to the GMs once as `effect.hook` (`{ effect: 'Falling', text, tokenId }`, the height in the text), unless its speed line says it hovers or a spell or an item holds it up. Nothing is applied.

**Turn controls.** While a fight is on, `initiative.state` carries `turnId`, new each time the turn passes. A member who is not the GM is told no more than their order shows: the turns of several combatants in a row that they are not sent go by the first one's `turnId`, until the turn is somebody's they are sent or a new round begins. `initiative.endTurn` (`tokenId`, `turnId`, optional `dice`) ends the acting combatant's turn: the GM may end any, a player only one whose token they control (otherwise `You can only end your own turn`), a spectator none. It passes the turn exactly as the GM's `initiative.next` does, with the same turn-end and turn-start hooks (effects' hooks and repeat saves, the next combatant's economy and reaction cleared, the surprise and death save prompts), and after the last combatant it starts the next round. A `turnId` that is not the turn now (sent twice, or after the turn passed) ends nothing and is answered `{ ok: true, advanced: false }`. `initiative.next` and the GM's `initiative.nextRound` take an optional `turnId` the same way; `initiative.nextRound` passes the turns left in the round one after another, each as `initiative.next` would (their turn hooks, round clocks and a surprise ending with the turn), without the surprise or death save prompt of a turn it passes over, and the next round starts at the top of the order. `initiative.start` takes an optional `surprised`, the token ids surprised at the start (SRD 5.1, Surprise): exactly those are marked, any other mark is taken off; left out, the marks set with `economy.set` stand. Under the campaign's `rules.surprise` `2024-disadvantage-initiative` every mark is taken off as the fight starts, list or not. A surprised combatant may not move on its first turn (a drop is refused as a move past its speed is, the GM's Place anyway aside), act (its player's `area.move` included), or react, and the mark comes off when that turn ends. Each answers through its acknowledgement when one is passed.

`initiative.previous { turnId?, skipCards? }` (GM only) moves the marker one combatant back, over the start of a round into the round before; on the fight's first turn it is refused with `This is the first turn of the fight`. It is guarded and answered as `initiative.next` is. Nothing is undone and no turn hook, clock, recharge or save prompt runs: every member is sent `initiative.state`, with the `turnId` the turn had before and the economy as it was spent. `initiative.next` then goes on through the turns that had begun already without their start or end a second time. While the GM's turn is held at count 20 it lifts the stop alone, and only the GMs are sent the order.

**Lairs and legendary actions (5E).** All of this is sent to the GMs alone; a member who is not a GM is sent nothing of it, not even one event more or less. `initiative.lair.set { tokenId, inLair }` (GM only) marks a stat block creature of the order as in its lair, or not. The mark lives with the fight: it goes when the creature leaves the order or the fight ends. Where the next pass of the turn would cross initiative count 20 (after every combatant at 20 or higher, before the next) and a marked creature can act (more than 0 hit points, not incapacitated, not surprised before its first turn has ended), the turn is held: the GMs are sent `initiative.state` with `lairStop { turnId, round, ofTurn }` (`ofTurn`: the turn's own id, for what is used once a turn) and `initiative.lair { round, held: true, lairs: [{ tokenId, mapId, name, lairActions: [{ name, description }], usedLast, used }] }`, and nothing else changes. The acting combatant's turn goes on, with its movement, reactions and once-a-turn features; no turn hook, clock or prompt runs. The request that held it is answered `{ ok: true, advanced: true }` as any pass is, a player's `initiative.endTurn` too. The next press passes the turn as usual. While it is held, a GM's `initiative.next`, `initiative.nextRound` and `initiative.endTurn` must name the stop's id, which a GM's `initiative.state` carries as its `turnId`; the turn's own id ends nothing. A player keeps the turn's own id, and their `initiative.endTurn` with it is answered as without a stop, refused for a token not theirs and `advanced: true` for their own, and passes nothing: the GM's next press does. There is one stop a round for all lairs, and none where no marked creature can act. `initiative.nextRound` passes over count 20 without a stop, and `initiative.start` is never held; both send `initiative.lair` with `held: false` where lairs may act, and so does the removal of the last creature on its own turn where the round's count 20 was still to come. A GM's `initiative.state` also has `lairs`, by token id, each with the actions marked as `used`.

`initiative.lair.use { tokenId, action }` (GM only) marks the lair action used on the last count 20, as free text of 1 to 200 characters, since an import keeps a lair's actions as one text without names. A second mark in the round replaces the first. It is answered `{ ok: true }`, with a `warning` where the round before had the same text. It writes no log entry. After a pass, and as a stop is held, the GMs are sent `initiative.legendary { creatures: [{ tokenId, mapId, name, left }] }`: the stat block creatures with legendary actions left, without the one whose turn ended, the one acting now, and those that are dead, incapacitated or surprised. It is not sent where there are none, on the press that leaves a stop, or for the turns `initiative.nextRound` passes over at once. Nothing is spent by it.

**The regional effects of a lair (5E).** Sent to the GMs alone. `initiative.lair.set { tokenId, inLair, mapId }` with the `mapId` of the creature's token also says that the scene is its lair: in a fight or not, for a stat block with lair actions or regional effects, kept on the token until it is taken back. A fight that starts marks such a creature in its order by itself. `lair.regional.get { mapId }` answers `{ ok: true, lairs: [{ tokenId, name, gone, effects: [{ name, description, rolls, checks }] }] }` for the marked creatures with regional effects; the GMs are sent the same as `lair.regional { mapId, lairs }` after each mark. `rolls` is what the text lets roll, `{ expression, chance?, words }`: dice, or a `chance` in a hundred (`1d100`). `checks` is each save and check it names, `{ ability, skill?, dc, save }`, for the GM to ask for. `gone` says that the creature is at 0 hit points. `lair.regional.roll { mapId, tokenId, effect, roll }` names a roll by its places in those lists and makes it, a secret roll of the GM's, answered `{ ok: true, total, words, happens? }` (`happens`: a chance came up).

**One fact of a stat block for the players.** `token.facts.get { mapId, tokenId }` (GM only) answers `{ ok: true, facts: [{ fact, text, shared }] }`: what a creature with a stat block of its own has now. A `fact` is `{ kind: 'ac' }`, `{ kind: 'hp' }` (a word: Unhurt, Hurt, Badly hurt at half, Near death at a quarter, Down), `{ kind: 'immunity' | 'resistance' | 'vulnerability' | 'conditionImmunity', what }` or `{ kind: 'trait', name, withText? }`. `token.fact.share { mapId, tokenId, fact, shared }` shares one or takes it back, and is answered with the same list. Whoever is sent the token whole then finds `facts: [{ kind, text, description? }]` on it, worked out anew with each copy, and nothing that says there is more. A trait goes by its name alone unless `withText` is true, and its text never goes while the creature's name is hidden. Nothing is sent of an obscured creature, nor of one in another creature's form by a spell. The stored list is `sharedFacts`, which only the GM is sent.

**The weather of a scene** is `Map.weather` (`{ kind, wind, direction, density }`) and `Map.shelteredAreas`, boxes in map pixels no weather falls inside; both are set with `PUT /api/campaigns/:campaignId/maps/:id`, and no socket event sets them. A page asks with `weather:request` (`{ mapId }`) once it has joined and on every map it opens, and is answered with `weather:state` (`{ mapId, weather, sheltered }`), whole each time; from then on it is sent the event again when its own copy would read differently. The GM's `sheltered` is the boxes as stored, with their ids. Everyone else is sent plain rectangles (`{ x, y, width, height }`) of the sheltered ground they see or have seen, worked out by the server from the tokens' sight, the walls, the lights and the painted fog, in half squares (`services/sceneWeather.ts`): never an id, a count, an outline of the rest, or a word that there is a rest. With neither painted fog nor dynamic lighting a player sees the whole picture and is sent all of the sheltered ground. What a player saw is kept by the server (`MapExploration.shelterSeen`) where the map remembers explored ground, and never taken from what a page reports. A map's own `shelteredAreas` is always an empty list for anyone but the GM (`map.changed`, the map routes). As with fog, a player is answered for the current map alone.

**Explored memory** is per user, per map, switched by `Map.explorationEnabled`. A client reports the parts of the map's raster (`utils/exploredParts.ts`: 8 by 8 a square, 4 by 4 on a large map) its vision has covered with `exploration:reveal`, as `frame` (the map it was seen on, `memoryFrame`; a report made on a map since resized is dropped without an error) and `runs`, at most 20,000 numbers a report (a longer report answers `error` and stores none of it; the web client sends what one sight covers in reports of at most that many); a report in the form used before 2.0.0 (`cells`, whole squares) is dropped without an error. The server unions the parts with what it holds, and sends what is new as `exploration:state` to that user's sockets in the campaign and to the GM sockets previewing that user (`whole: true` marks an answer to a request, a reset or a memory moved with the map's picture, which replaces what the page holds), so a GM's Player Preview follows a player's memory as it grows. The reports that arrive within a second are written together, at most once a second per map and user, so the memory a client is sent can trail its reports by up to a second; reports that add no part the server does not already hold are neither written nor answered. A GM socket is previewing the user its last `exploration:request` named; one that has named nobody is sent no one else's memory, and the web client asks once more naming nobody when a preview closes. A GM may name another member in `exploration:reveal` and write that player's memory on their behalf, which is what Player Preview does as the previewed token moves; anyone else may only write their own. A GM's report naming nobody, or naming the GM, is dropped without an answer: the web client never sends one, and the GM has no memory of their own. A report for a map the sender may not write to, or one whose memory is off, is dropped without an `error`: the client sends reports on its own, and one can cross a map switch or the GM turning memory off. `exploration:request` returns a user's own memory (a GM may name another user, for Player Preview, and from then on follows that user's), and `exploration:reset` lets the GM forget everyone's memory of a map. On a map too large for fog (see above), `exploration:request` answers `error` with the same message and `exploration:reveal` is dropped without one. **The server never reads explored memory when deciding which tokens to send.** It only greys in map artwork every client already holds, so a forged reveal can show a player nothing they were not already given.

## Drawings on the map

A drawing is a stroke, a shape or a text label on a map, stored as one row and sent to everyone who may read the map. Who may draw, erase and be sent one is decided by `utils/drawingRules.ts`, and the limits are in `validators/drawingLimits.ts`; both files are shared byte for byte with the client, which offers what they allow.

**Who may draw.** The GM, on any map of the campaign, at any time. A player, on the map the campaign is showing, while the campaign's **Players may draw** is on (`playersMayDraw`, on by default; see `PUT /api/campaigns/:campaignId`), except while the session is paused or has ended (status `PAUSED` or `INACTIVE`), the rule a player's token moves follow. A spectator never. `drawing:add` refuses with `Spectators cannot draw on the map.`, `The GM has turned off drawing for players.` or `Players cannot draw while the session is paused or ended.`, and a player's add on any map but the current one with `Map not found`, as for a map of another campaign or an id that names nothing. The same rule decides `drawing:preview`, the laser pointer included.

**What a drawing is.** `drawing:add` takes `mapId`, `drawing`, and optionally `opId` (as on wall and light edits) and `previewId` (the stroke's preview, below). `drawing` has these fields; any other, an `id` or an `authorId` included, is ignored, since the server makes the id and takes the author from the connection:

| Field | What it takes |
| --- | --- |
| `kind` | `pen`, `line`, `arrow`, `rect`, `ellipse`, `polygon` or `text` |
| `points` | `[[x, y], ...]` in whole map pixels from the map's top-left corner, as walls and lights are: within 250,000 of the corner either way, and no more than 500 of the map's squares past its edges (`A drawing reaches too far outside the map. …`). A `pen` has 2 to 2,000 points, a `polygon` 3 to 2,000 corners, a `line`, an `arrow`, a `rect` and an `ellipse` exactly 2, and a `text` label exactly 1 |
| `color` | `#rrggbb` |
| `fillColor` | `#rrggbb`, or `null`, the default; only a `rect`, an `ellipse` or a `polygon` may be filled |
| `width` | a whole number of map pixels, 1 to 64 |
| `text` | a `text` label's words: 1 to 200 characters once control characters and direction marks are removed and the ends trimmed; left out, or `null`, for every other kind |
| `audience` | `ALL`, the default, or `GM`, for the GM alone (`DM`, as versions before 1.7.0 sent it, is read as `GM`); a player's drawing is stored as `ALL` whatever they send; anything else is refused with `A drawing's audience must be ALL or GM` |
| `layer` | `MARKUP`, the default and the only layer drawn on so far; anything else is refused with `Drawings can only be made on the MARKUP layer` |
| `rotation` | whole degrees, 0 to 359, default 0 |
| `sortKey` | a whole number from -1,000,000 to 1,000,000, default 0. Drawings are drawn, and sent, in `sortKey` order, then in the order they were made, then by `id` |

A field outside these is refused with a message saying what is wrong, such as `A polygon needs at least 3 corners`, and nothing is stored.

**What a map holds.** A map's markup layer has two shares, each with room of its own: the GM's, every drawing for the GM alone, whoever wrote it, and those for everyone whose author is the campaign's GM as an add is counted (the GM seated first, should an older version have left two), and the players', every other drawing for everyone (a player's, a former GM's, a removed member's, one whose author's account is gone). Each holds at most 1,000 drawings, and 100,000 points across them, so one player filling the players' share never stops the GM drawing; both full, a full fog and 5,000 walls fit in the 10 MB one map file of a campaign archive may hold (about 5 MB), with room beside them for about 800 tokens carrying the longest stat block in the SRD; the export refuses a map whose file would pass 10 MB, and says so. An add past its share's room is refused with `The players' share of this map's drawing is full. Erase some first.`, or for the GM `Your share of this map's drawing is full. Erase some first.`; neither gives a count, and a player's names only the players' share, which holds only drawings a player is sent, so it tells them nothing they cannot count. A share is counted under the map's lock with the add, so adds sent together cannot pass it, and every other drawing write, and Edit Map, takes the same lock. Its drawings are counted first; their points are added up only once it holds enough drawings for its budget to be within reach, fifty of the longest strokes, since that reads every drawing's points.

**Answers.** `drawing:add`, `drawing:remove`, `drawing:clear_mine` and `drawing:clear` take an acknowledgement function as their last argument and answer it once: `drawing:add` with `{ ok: true, id, opId }`, `id` being the new drawing's, and the others with `{ ok: true, opId }`; a refusal is `{ ok: false, error }`, with no `error` event. Without one, a refusal is an `error` event, as for every other event.

**Who is sent what.** `drawing:added` carries `mapId`, `drawing` (the fields above, with `id`, `authorId`, which is null once that account is deleted, and `createdAt`), and the `opId` and `previewId` the add was sent with. It goes to every socket that may read the map, the whole campaign for the map it is showing and the GM's sockets for any other, the sender's included; a drawing whose `audience` is `GM` goes to the GM's sockets alone. Every path follows that rule: `drawing:removed`, `drawings:cleared`, `drawings:state`, the previews, and the REST read, `GET /api/campaigns/:campaignId/maps/:id/drawings`. A drawing for everyone reaches every player who may read the map whatever the fog, as walls and doors do, and the app draws it over their fog and darkness, the topmost layer of the map; a drawing to keep from players is one for the GM alone.

**Erasing.** `drawing:remove` takes `mapId` and `drawingId`. The GM may erase any drawing. A player may erase only their own drawings for everyone (`You can erase only your own drawings.`), at any time, during a pause or with **Players may draw** off too; a drawing for the GM alone goes with the GM's seat, so one who has left it cannot erase those they wrote in it, which they are no longer sent. A spectator may erase none, their own from before a demotion included (`Spectators cannot erase drawings.`). A drawing that is not on the map named, or one the sender is not sent, is answered `Drawing not found`, as an id that names nothing is. `drawing:removed` (`mapId`, `drawingId`, `opId`) goes to the readers who had the drawing. `drawing:clear_mine` takes `mapId` and erases every drawing of the sender's on the map's markup layer that the same rule lets them erase: all of them for the GM, those for everyone for a player. `drawing:clear`, the GM's alone (`Only the GM can clear the drawings`), takes `mapId` and `layer` (`MARKUP`, the default) and erases every drawing on it; with `authorId`, a member's user id, it erases only that member's drawings for everyone, as their own `drawing:clear_mine` would (one for the GM alone they wrote in the GM's seat stays with the seat), or every drawing of the GM's own when it names the GM. An `authorId` with no drawing on the map erases nothing; one that is not a user id is refused with `authorId must be a member's id`. Both send `drawings:cleared` (`mapId`, `layer`, `opId`, and the member's id as `authorId` from `drawing:clear_mine` or a `drawing:clear` that names one) to the readers who had any of the drawings erased, and nothing when there were none.

**Previews and the laser pointer.** While a stroke is drawn, the draw tool sends `drawing:preview` with `mapId` and `preview`: `previewId` (1 to 64 letters, digits, hyphens or underscores, the stroke's own label), `kind`, `color`, `width`, `audience`, `laser` (true for the laser pointer, whose stroke is never stored), `points` (at most 64 a frame; a stroke sends the points it added since its last frame) and `end` (true on a stroke's last frame, kept or cancelled, so other screens drop it at once; a laser pointer's end frame carries `laser: true`, and other screens leave its head a moment as a dot before it fades). Nothing is stored. `drawing:previewed` (`mapId`, the sender's `userId`, `preview`) goes to every other socket that may read the map, never back to the socket that sent it (the sender's other tabs are sent it); a player's frames and the laser pointer's are for everyone, the GM's for the GM alone when its `audience` says so. Whether the sender may draw there, and which map the campaign is showing, is decided at most once a second for each stroke, so a pause or **Players may draw** turned off reaches a stroke already under way within a second; a map switch reaches it at its next frame. A frame past the 60 a second one user may send, a refused one and a malformed one are dropped without an answer. An add may carry its stroke's `previewId`, which `drawing:added` echoes, so the other screens put the stored drawing in the preview's place. The app's draw tool sends in each frame of a `pen` stroke, a `polygon` and the laser pointer the points added since the last, and in each frame of a `line`, an `arrow`, a `rect` or an `ellipse` its two points whole, which a page draws in place of the last; a stroke held still, and a polygon between its corners, sends a frame a second (with no points, or the laser's point again), and a page fades a stroke whose frames stop. A polygon whose frames stopped long enough for that ends its preview and starts again under a new `previewId`, every corner in its first frames.

**Asking for a map's drawings.** `drawings:request` with `mapId` is answered with `drawings:state` (`mapId`, `drawings` in drawing order), the drawings the sender may be sent, for a map they may read; for any other map it answers nothing, as `walls:request` does. The server also sends `drawings:state` by itself, to every socket that may read the map and with the drawings each may have, so a page replaces its list: after `PUT /api/campaigns/:campaignId/maps/:id` changes the map's drawn size and so scales its drawings (each point across and down by the map's own two changes, rounded to whole pixels and kept within 500 squares of the resized map's edges, each width by their mean, kept to 1 to 64), and, for the map the campaign is showing, after a member's role changes or the GM's seat is handed over, so a page never keeps a drawing for the GM alone once its role may not have it. That list is read and sent under the map's lock, so a drawing added or erased meanwhile is in it or arrives after it.

## Spell areas on the map

A spell area is a template placed on a map for the table, a row of its own beside the drawings: a `sphere`, `cylinder`, `cone`, `line` or `cube`, drawn in an element's colour and pattern (`fire`, `cold`, `water`, `lightning`, `acid`, `poison`, `necrotic`, `radiant`, `thunder`, `force`, `psychic`, or `none`; how it looks, not a damage type). Who may place, erase and be sent one is the drawings' rule: the GM at any time; a player while **Players may draw** is on and the session is live; a spectator never. A player's is for everyone; one whose `audience` is `GM` goes to the GM's sockets alone, on every path.

**Placing.** `area:add` takes `mapId`, `area` and optionally `opId`. `area` has `shape`, `anchorX` and `anchorY` (map pixels from the top-left corner, within the region a map's walls may reach), `angle` (radians, clockwise from pointing right; a cone's or a line's aim, default 0), `sizeFt` (a radius, length or side, 5 to 500 whole feet), `widthFt` (a line's, 5 to 100; null for every other shape), `exact` (placed freely rather than on the square it was placed in), `element` (default `none`), `animated` (default true), `label` (at most 60 characters, or null), `spellId` (a reference, at most 64 characters, or null) and, for the GM, `audience`. Sizes are feet, so an area is drawn by the map's feet per square; the pivot, a cone's apex and a cube's squares are worked out from the anchor and the grid as it is drawn. Each share of a map, the GM's (areas for the GM alone and the campaign's GM's own) and the players' (every other), holds 100. Answered `{ ok: true, id, opId }`; `area:added` (`mapId`, `area` with `id`, `authorId` and `createdAt`, `opId`) goes to each reader it may be sent to, the sender included.

**Erasing.** `area:remove` takes `mapId` and `areaId`: the GM any, a player their own for everyone, at any time; one the sender is not sent is answered `Area not found`. `area:removed` (`mapId`, `areaId`, `opId`) goes to the readers who had it. `area:clear` takes `mapId` and erases every area for the GM, a player's own for a player, none for a spectator; `areas:cleared` (`mapId`, the player's id as `authorId` for a player's clear, `opId`) goes to the readers who had any of them.

**Asking for a map's areas.** `areas:request` with `mapId` is answered with `areas:state` (`mapId`, `areas`, oldest first), those the sender may be sent, for a map they may read; the REST read is `GET /api/campaigns/:campaignId/maps/:id/areas`. The server sends `areas:state` by itself after Edit Map resizes the map, which moves every anchor with it, and after a role change. Which tokens an area covers is worked out on each screen from the tokens it draws; the server works out only which creatures stand in a zone or an aura, below.

**Zones and auras.** `area` also takes, each optional: `followTokenId` (a token on the map, a player's only one they control: the area sits on its centre, `exact`, and moves with it; `areas:state` is sent when it does), `remainingRounds` (1 to 14400; counted down at the followed token's turn, else as the round wraps, and ten a minute by `time.pass`; at 0 the area ends as `area:removed`), `effect` (`none`, `slowed`, `damage`, `difficult`, `heavilyObscured`, `magicalDarkness`, `protection`, `light` or `dimLight`; default `none`), `damage` (dice such as `3d8` or `2d10+2`), `damageType`, `saveAbility` (`str` … `cha`), `saveDc` (1 to 30, needs `saveAbility`; left out, the followed character's spell save DC) `difficultTerrain` (default false: each square of a square map whose centre lies in an area for everyone costs double to move into, as a painted square, whatever `effect` says; an area with effect `difficult` counts the same) and, for the GM and only on a line, `blocksSight` and `blocksMovement`. Each creature whose token's centre stands in an area with `slowed`, `damage`, `protection` or dice carries an effect whose `source` is `{ kind: 'area', name, id: <area id> }` (`effects.state`), added and ended by the server as tokens move and areas come and go; it ends at once when the creature leaves and cannot be ended by hand (`effect.end` answers an error, `canEnd` is false), nor sent in `effect.apply`. An area that follows a token spares it and its side (players, friendly creatures and characters are one side, every other its disposition, hostile where none is set); `protection` (Aura of Protection) gives its token and its side a bonus to every save of the token's Charisma modifier, at least +1. Dice meet a creature that enters the area (the moved token) or starts its turn there, as `automation.effects` says: `manual` only tells the GM, `suggest` rolls the dice and the save (posted as rolls; half on a success) and proposes the damage, `auto` also applies it. The dice (`dice.rolled`) are the table's where every player of the campaign, connected or not, is sent the creature; else they, and a player character's save beside them, are secret: the GM's and, where a player controls the creature, that player's, live and in the dice history. This holds for every way an area or trigger deals its dice. The GM is told `area.damage` (`areaId`, `mapId`, `tokenId`, `characterId?`, `name`, `when` `enter` or `turnStart`, `mode`, `dice`, `damageType`, `rolled?`, `save?` `{ ability, dc, total?, passed? }`, `amount?`, `applied`). A line that blocks sight is a wall in the map players are sent (its middle line), so their tokens and sight stop at it. An area with `light` (Light, Daylight) sheds a light at its centre, bright to its radius and dim as far again, and one with `dimLight` (Dancing Lights) dim to its radius; for everyone, not a trigger, they count as map lights in what players are sent and in what their page draws (a followed one moves with its token), and players are sent the map again as one is placed or ends.

**Moving, hurting along a path, concentration (D2).** `area` also takes, each optional: `movementCost` (2 to 4, or null: the feet a foot inside costs, Plant Growth and Wall of Thorns 4, counted by the movement rule in place of difficult terrain's 2), `damageWhen` (`enter`, the default: on entering and at the start of a turn inside; `moved`: the dice once for every 5 feet a creature travels inside, along its walk or a push, Spike Growth; `turnEnd`: to a creature that ends its turn within `sizeFt` of the area's square, and to one the area is rammed into by `area.move`, Flaming Sphere) and `concentrationOf` (a 5E character of the campaign, a player's only their own, whose sheet concentrates on the area's spell now; the area ends as `area:removed` once that sheet no longer concentrates on it; or, from the GM alone, the token of a stat block creature on the map, which concentrates on the area's spell from then on: refused outside `auto` while it holds another spell). A Wall of Stone whose clock runs out while its caster's concentration still holds it stays, its clock and caster let go. A trigger takes `concentrationOf` but none of the other two. Every area carries the three fields when it is sent. `concentrationOf` is the GM's and the caster's own player's: every other player is sent `null` by every path (`area:added`, `areas:state`, `areas:request`, the REST read). A creature that stops a `token.push` or an `area.move` still stops it, but to a player not sent that creature the answer says `stoppedBy: 'early'` (and `rammed: null`), and the push's `chat.system` line says only that it stopped early unless every player of the campaign is sent the creature; the GM's sockets and the GM's history read the full line (kept in the stored message's `metadata.gmContent`, which is sent to nobody). A pushed token that is not sent to every player, before the push and after it, writes no line for the players at all, live or in `GET /api/campaigns/:campaignId/messages`: the GM's alone. A pusher that is not sent to every player is "a point" in the players' line, and the push of a secret combat event names neither the spell nor the caster in it.

**Light from spells.** An area placed with a `spellId` of a library spell the campaign may read (its own or a shared one) is worked out against the map's other spell areas (services/spellLight.ts). Daylight ends each area of `magicalDarkness` cast from a spell of 3rd level or lower that it overlaps, and Darkness each area of `light` or `dimLight` from a spell of 2nd level or lower; the ended ones go as `area:removed`. An area that one already there would end is refused (`<label> dispels it where their areas overlap`). The spell's own level counts; an area without a spell neither ends nor is ended.

**Conditions.** `area` also takes, each optional, on an area or a trigger: `condition` (an SRD condition in lower case that a failed save gives; needs `saveAbility`), `conditionLasts` (`inside`, also where null: while inside the area; `area`: until the area ends; `rounds`: `conditionRounds` rounds; `save`: until a `conditionSave` save at the end of one of its turns succeeds, or `conditionRounds` pass where given; `removed`: until it is taken off), `conditionRounds` (1 to 14400) and `conditionSave` (an ability). An area sent carries the four only where it has a `condition`. `damageWhen` also takes `appear` (only those inside as the area is placed) and `appearEnterTurnEnd` (those, one that enters, and one that ends its turn inside; never at a turn's start). An area placed with the `spellId` of a spell named Entangle, Web, Grease, Sleet Storm or Black Tentacles and no `condition` is given the SRD's (Black Tentacles: 3d6 bludgeoning too, where it names no dice). The save DC is `saveDc`, else the followed character's, else that of the character or the creature (its stat block's) in `concentrationOf`. A failed save gives an effect named after the area, `source` `{ kind: 'area', name, id: 'cond:<inside|bound|free>:<area id>' }`: in force in `auto`; a pending one for the GM (`effect.accept`, or `effect.end` to decline) in `suggest` and where no DC or roll could judge the save; in `manual` none. The GM alone may end it by hand (`effect.end`). A creature that has the spell's effect already gets no second one, and saves against one such area at most once a turn. Each outcome goes to the GM as `effect.hook` (`effect`, `text`, `tokenId` or `characterId`); `area.damage` and `trigger.fired` carry `condition`, `area.damage` with `dice` empty where there are none and `when` also `appear`.

**Triggers.** `area` also takes, from the GM alone (`Only the DM can place a trigger`): `kind` (`area`, the default, or `trigger`), `triggerFiresOn` (`any`, also where left out, or `kind`), `triggerCreatureType` (an SRD creature type in lower case, needed with `kind`), `onceOnly` (default true) and `hiddenFromPlayers` (default false). The trigger fields are refused on an area, and a trigger has no `followTokenId`, no wall and `effect` `none`; its `damage`, `damageType`, `saveAbility` and `saveDc` are what it deals. Every area carries the five fields when it is sent. A trigger hidden from players is sent to no player or spectator by any path (`area:added`, `areas:state`, the REST read, `area:removed`) until it fires. A token whose centre moves into a trigger (outside where it started, inside along the straight line to where it stopped; a teleport where it lands) sets it off, an object never, and with `kind` only a creature of that type (a stat block's `creatureType`; a character counts as humanoid). Then a once-only trigger is deleted at once (`area:removed` to the readers who had it), and one that stays is shown to the players (`areas:state`). The GM is sent `trigger.fired` (`id`, `areaId`, `mapId`, `tokenId`, `characterId?`, `tokenName`, `name`, `spellId`, `dice`, `damageType`, `save?` `{ ability, dc }`, `hidden`, `onceOnly`, `mode`), a card kept in the database (`TriggerCard`) until answered, so a restart of the server loses none, and sent again with the GM's `areas:request` for its map; a campaign keeps its newest 50. `trigger.resolve` (`id`, `choice` `resolve` or `skip`; the GM alone) answers it with `{ ok: true, id }`, and `trigger.resolved` (`id`, `areaId`, `mapId`, `choice`) goes to the GMs; a card answered already is refused `That trigger is no longer waiting`. Resolve deals the dice and the save as a zone's on entering, by `automation.attackDamage` (`mode`): `manual` only says them, `suggest` rolls both and proposes the damage, `auto` also applies it, told as `area.damage` with `when` `trigger`. Skip deals nothing.

**Glyph of Warding.** A trigger also takes `triggerOn` (`enter`, the default: a creature moving in, as above; `door`: its door, `triggerDoorId`, a door's wall segment id on the same map, opened; `manual`: the GM sets it off), `burstFt` (feet, 5 to 500: explosive runes' 20-foot sphere) and the spell it holds, `storedSpellName` (up to 60 characters), `storedSpellLevel` (1 to 3, or up to `glyphSlotLevel`), `glyphSlotLevel` (3 to 9: the slot the glyph is cast with, when above 3rd; null is 3rd) and `storedSpellId` (a library id, a reference only); all are refused on an area, `door` needs `triggerDoorId` and `triggerDoorId` needs `door` (`A trigger set off by a door names that door`), the level, the slot level and the id need the name, a spell above the glyph's slot level (3rd by default) is refused, and a door not on the map is refused `The door that sets the trigger off is not on this map`. Every area carries the six fields when it is sent. A player may place a trigger only as a glyph's caster does: `hiddenFromPlayers` and `onceOnly` both true, under the same Players may draw rule as any area; hidden, it is sent to no player, its caster included, until it fires. A player's place in the players' share counts only the areas players are sent, so the hidden glyphs never fill it nor show in its refusal; their own limit is 100 a map (`This map holds 100 glyphs players have hidden already. Ask the DM to clear some.`). A trigger sent to anyone but the GM, once shown, carries `triggerOn` `enter` and the five other fields null, whatever they are. A door goes from not open to `door-open` on any path (a player's or the GM's `wall:update`, `walls:replace`, the REST wall routes) and each `door` trigger on it fires for the creature nearest the door, the opener's own first; a token on the spirit layer is never a trigger's opener, setter or target. `trigger.fire` (`mapId`, `areaId`, `tokenId` or null; the GM alone, `Only the DM can set a trigger off`) sets any trigger of the map off for that creature, answered `{ ok: true, id }`; a trigger not on the map is refused `That trigger is not on this map`, a token not on it `That creature is not on this map`. However it fires, a once-only trigger is gone and the GM is sent a `trigger.fired` card for each creature it deals to: with `burstFt`, every creature (no object) whose centre is in that sphere round the trigger's anchor, walls or not; otherwise the one that set it off. When that is nobody, the GM gets one card with `tokenId` null and `tokenName` empty, whose Resolve deals nothing. The cards are written in the transaction that deletes a once-only trigger. The card also carries `triggerOn`, `burstFt?` and `storedSpell?` (`{ id, name, level }`). Resolve on a card with `storedSpell` deals no dice: the GM casts the spell at that creature with its own flow.

**Traps found and disarmed.** A trigger also takes, from the GM alone and refused on an area: `detectDc` (1 to 30, the DC to notice it), `disableDc` (1 to 30, the DC to disarm it), `magical`, `dispelDc` (1 to 30, a magical one's alone) and `disabled` (default false: disarmed, it never fires and stays on the GM's map). All five go to the GM alone. A shown trigger is sent to everyone else by its place, shape, label and look: its damage, save, condition, whom it waits for and whether it fires once are left at their defaults, except to the player who placed it.

**What a trap does.** A trigger also takes, from the GM alone and refused on an area and on a player's glyph (`Only the DM can give a trigger attacks, a fall, a second kind of damage, or a condition no save prevents`), each null by default and sent to the GM alone:

- `attack` `{ bonus, count, targets, rangeFt? }`: `count` (1 to 10) attack rolls of d20 + `bonus` (-5 to 20) against Armor Class. `targets` `trigger`: at each creature the trigger deals to. `random`: one card for a firing, and at Resolve each roll picks one creature (no object) within `rangeFt` feet of the anchor, which may be the same again; it needs `rangeFt`, and `burstFt` is refused beside it.
- `extraDamage` and `extraDamageType`: a second kind of damage. On a trigger `damage` and `extraDamage` are dice, or a whole number from 1 to 99 as text.
- `turnOrder` `{ initiative, actions }` (-10 to 50, 1 to 5), only with `onceOnly` false: the trap acts by itself in every round of a fight on its map, as the turn passes that count and after every combatant of it, on the creatures inside. Each action sends the GMs a `trigger.fired` card for each of them (`acts` `{ action, of }`), to resolve or skip. With nobody inside nothing happens. It is no combatant and the players are sent nothing of that. A hidden one is shown as it acts on a creature every player is sent, else as a GM resolves its card.
- `damageOnSave` and `extraDamageOnSave`: what a passed save leaves of each, `half`, `none` or `full` (the save does not touch it); null as before.
- `conditionAlways`: a condition given whatever the save says, until it is taken off; with `attack`, to whoever is hit. `condition` follows the failed save, and is another one.
- `fallFt` (10 to 200, not beside `attack`): the trap drops the creature. The falling damage, 1d6 bludgeoning for every 10 feet and at most 20d6, is a part of its own that no save lessens, and a creature that takes any of it is prone, until it stands up. The token is neither moved nor given another elevation.
- `escapeDc` and `escapeAbility` (both or neither, beside a condition): the check to get free of `conditionAlways`, else of `condition`. The effect that holds the creature carries it as `escape`, so `effect.escape` can try it and who controls the creature is sent its DC, as of any `escape`; no other DC of the trap is sent. The reminder at the start of its turn names the ability and never the DC.

A trap with `magical` false deals nonmagical damage, a nonmagical attack's only where it has `attack`; any other deals magical damage, as before. Its card (`trigger.fired`) also carries, where set, `attack`, `extra` `{ dice, damageType }`, `damageOnSave`, `extraDamageOnSave`, `conditionAlways`, `fallFt` and `escape` `{ ability, dc }`; a `random` one names the creature that set it off. Resolve makes the attack rolls before `trigger.resolved`, which then carries `attacks`: `[{ tokenId, name, face, total, ac, outcome }]`. A 20 hits and doubles the dice of both parts, a 1 misses, and where the Armor Class is not known `outcome` is null, nothing is dealt and the GM is told the total (`effect.hook`). Damage, save and conditions then follow for each hit. The rolls are secret ones of the GM's: nobody else is sent them, live or in the dice history. In `manual` nothing is rolled and one line says what is owed. `area.damage` of a trap with two parts, or with a rule for the save, also carries `parts` `[{ dice, type, onSave?, amount? }]`; `damageType` is null where the types differ. `magical` false is on it where the trap's damage is not magical, with `attack` false where no attack roll dealt it (as `token.damage` and `character.hp.update` take it), and `critical` true where its attack roll was a 20 (two failed death saves for a character at 0 hit points). A character takes both parts as one hit.

Four events, the GM's alone and each answered through its acknowledgement (services/trapDetection.ts). A member who is no GM gets the same refusal whatever they name.

- `trap.notice` `{ areaId }` → `{ areaId, mapId, detectDc, characters, checks }`: every player's creature on the trap's map as `{ tokenId, name, passive, light, notices, distanceFt, inSight, reasons? }`. `passive` is its passive Perception, less 5 where the trap's square is dim to it or the scene has a condition on sight, and conditions on rolls are automatic; `reasons` names those conditions, which count neither in darkness nor within its blindsight; `light` is `clear`, `dim` or `dark`; `notices` is true at the DC or above, false, or null where nobody can say (no passive, no DC, or a square it cannot see). Distance and sight are told and decide nothing. `checks` are the SRD's checks to work it out and disarm it, as labels.
- `trap.state` `{ areaId, hidden?, disabled? }` → `{ areaId, hidden, disabled }`. A trap is found while it is not hidden: the players are then sent `area:added`, and `area:removed` once it is hidden again. Any other change reaches the GMs alone, as `areas:state`.
- `trap.disarm` `{ areaId, tokenId, total, how, setsOff?, requestId? }` → `{ areaId, disabled, setOff, checks }`: the total of a check against `disableDc` (`how` `tools`, or `arcana` for a magical trap) or `dispelDc` (`dispel`). At the DC it is disabled; below, it stays armed, or with `setsOff` goes off at that creature as `trigger.fire` would. With a `requestId` it is done once in the campaign: sent again within ten minutes, by any DM, it is answered as the first was, with `repeated`.
- `trap.sense` `{ tokenId }` → `{ line, traps }`: Find Traps cast by that creature. `traps` are the armed ones within 120 feet with no wall between, for the GM's own view; `line` is to read out, and names each general nature once, without count, distance or place.

`trap.noticed` `{ areaId, mapId, characters }` goes to the GMs unasked when a player's creature ends a move within 30 feet of an armed trap the players do not have and notices it, or may: once for each trap and creature, and once more as the trap first comes into the creature's sight, or, in sight already, as it notices what nobody could say before; never a third time. Kept in memory.

**Forcing and picking a door.** `door.try` (`doorId`, `how`: `force` or `pick`, optionally `requestId`; players alone, on the current map) has a token the player plays beside the door make the check against the door's DC: Strength to force it (`breakDc`, else `lockDc`; a crowbar gives advantage, a portable ram +4), or Dexterity with thieves' tools to pick it (proficiency and the tools in the inventory; not a `stuck` door). Forced it is stored `door-open`, picked `door-closed`. It answers `{ ok: true, opened, how, total }` and never names the DC; a door with no DC is told to the GM. With real dice `ask: true` answers `{ ok: true, expression, purpose, floor? }` and spends nothing, and `typed: { total, natural? }` is the total thrown. A creature without a 5E sheet is taken with a typed total for either way, to pick a lock only where no token of that player's at the door has a 5E sheet; without one only its stat block's Strength forces a door. What a 5E sheet lacks to pick a lock is refused with a typed total too.

**Siege weapons (5E, server side).** An object token may carry `siege` (GM only on write, by the token routes; `utils/rules/siegeWeapons.ts`): `{ kind, steps: [{ do: 'load' | 'aim' | 'fire', label }], done, shot?, cover?, solo? }`. `shot` is `{ bonus? | save?: { ability, dc, half? }, damage, type, rangeFt, longFt?, minFt?, area?: { shape: 'sphere' | 'cube', sizeFt }, arc?, only?: 'structures' }`. `siegeTokenBody(kind, feetPerSquare)` gives the body of a shipped one for `POST .../tokens`, every number of it the DM's to change; a change of `siege` rewrites the actions of its stat block. A player who is sent the token and its name is sent `{ kind, steps, done }` alone, and never the GM's `siegeLog`, the steps taken of late.

`siege.step` (`mapId`, `tokenId`, `crewTokenId`, `step`: the `done` the sender sees, optionally `target`, `cover`, `typed`, `typedDamage`, `ask`, `spend`, `requestId`) takes the next step. The crew is a creature the sender controls within 5 feet (or one square) of the weapon; the GM may leave it out. In a fight the step takes the crew's action by `automation.standardActions`, on its own turn; with `solo` the further steps of that turn go with the same action. Firing names a `target`: `{ tokenId }`, `{ wallId }`, or for an area `{ point: { x, y } }` in map pixels. Past the range, nearer than `minFt`, or with a wall between (not for `arc`) a player is refused and the GM warned. The shot is a `combat.request` of the crew's in every other way: `eventId` names its event, with `typed` d20s its damage is asked for (`combat.damage`). An area also takes the objects with a substance in it, and the doors and walls that can be damaged. `typedDamage` is what the dice of a save's damage showed, one total for each part with dice. Answered `{ ok: true, done, eventId?, wall?, warning? }`; with `ask`, which takes nothing, `{ ok: true, step, expression?, damage?, save?, rangeFt?, longFt?, minFt?, area?, arc?, only? }`.

`siege.undo` (`mapId`, `tokenId`) takes the weapon's last step back, up to eight in a row: the step, its action while the turn lasts, and of a shot all it did, by the `combat.undo` of its event, so that what was taken back there is not given back twice. An event that still waits is closed, and what of it had landed goes back. Where that undo is refused, so is this. A shot at one wall has no event; the weapon keeps what the wall lost. A player takes back their own step within its turn; a shot is the GM's to take back, and not before it has a result. Answered `{ ok: true, done, warning? }`; the warning says what the GM has to give back by hand, as of an event cleared from the history or taken back after more than a day.

**Doors and walls that break (server side).** A wall segment may carry `structure`: `{ substance, hp: { current, max }, ac?, damageThreshold?, was? }`, the GM's alone. A door without one is a wooden one with 18 hit points; a wall or window without one cannot be damaged. Its Armor Class is its substance's unless `ac` says otherwise; poison and psychic damage and a hit below the threshold do nothing. At 0 hit points it is `broken: true`, which everyone is sent, and stands as a `door-open`: sight and ways are open, and no player shuts it: their `wall:update` is answered with an `error` of its own. Several walls hit by one area go out as one `walls:replaced`. The GM mends it with `wall:update`, by another type or by hit points.

`wall.damage` (GM only: `mapId`, `wallId`, and `parts` as `token.damage` takes them or the `strikeId` of a hit that waits) is answered `{ ok: true, hp, amount, broken, reason? }`. `wall.attack` is an attack of `combat.request` with `wallId` in place of `targetTokenId`, without a spell or a reaction: it takes the same part of the turn and the weapon's ammunition. A player attacks only a wall they see, by the rule of `door.try` and `wall:update`; one they do not see, one without hit points, a shut secret door and one that is not there get the same refusal. It is answered `{ ok: true, outcome, total, critical?, applied?, broken?, strikeId?, throws?, ammo?, warning? }`. With `typed` d20s a hit is answered with `throws`, and `wall.attack.damage` (`strikeId`, `typed`: one total for each part with dice) gives what they showed. Whether a hit goes on at once follows `automation.effects` (the GM's) and `automation.playerResults` (a player's); a player's hit on a door without a `structure` waits for the GM in every mode. A campaign keeps its last 50 hits that wait. Each hit is told to the GMs as `wall.struck`: `{ mapId, wallId, by: { tokenId, name }, with, applied, parts?, hp?, amount?, broken?, reason?, strikeId? }`; with `applied: false` and a `strikeId` it waits for their `wall.damage`, or for `wall.dismiss` (GM only: `strikeId`), which lets it go: nothing of it lands. However it ends (put on, let go, taken back with its shot, or too old), the GMs are sent `wall.struck.over`: `{ mapId, wallId, strikeId }`, and its card closes.

**Secret doors.** A door's wall segment may also carry `secret` (true, never false), `findDc` (1 to 30, the DC to find it), `breakDc` (1 to 30, the DC to force the door where it is not `lockDc`) and `stuck` (true, on a `door-locked` door: stuck or barred). The GM sets them on every path that writes a wall; anyone else is sent a wall without any of the four. A secret door that is shut is sent to them as a segment of type `wall`, on every path, and answers them as one: `wall:update` refuses it with `Players may only toggle doors`, a trigger cannot name it as its door, and a token moved across it is not refused. An open one is an open door; a player who shuts it is sent a wall. Changing `findDc`, the lock or `secret` on a wall they hold as a wall sends them nothing; taking `secret` off sends the door. `stuck` goes when the door is stored as any type but `door-locked`, and `door.knock` frees the door. Where a player shuts a secret door, or the GM's write leaves `stuck` on a door that is not locked, `wall:updated` (and `walls:replaced`, for the latter) goes out without the sender's `opId`: what is stored is not what their page drew, so it takes the event.

- `door.notice` `{ mapId, wallId }` → `{ mapId, wallId, findDc, characters }`: who would notice that secret door, each as in `trap.notice` (a tie notices). The distance is to the square beside the door on the creature's side, and the door itself is no wall in between. Any other wall is refused `That is no secret door on this map`; anyone but the GM is refused before it is read.

`door.noticed` `{ mapId, wallId, characters }` goes to the GMs unasked, as `trap.noticed` does, for a shut secret door with a `findDc`.

## Music at the table

The server keeps one now-playing state per campaign: a single track, a YouTube video, or a playlist. It is stored with the campaign (the `atmosphereAudio` key of its vibe settings), so it survives a restart, and the last GM action wins. Every member's page plays it from the state alone; no page, the GM's included, has to stay open for the music to go on.

**The state.** `atmosphere.state` carries `{ state, serverNow }`. `serverNow` is the server's clock in milliseconds, so a page can work out where the track is without trusting its own clock: the position is `(serverNow or the page's estimate of it) - state.startedAt`, or `state.pausedAt - state.startedAt` while paused. `state` has `version` (raised by every change), `assetId` and `title` (`null` when nothing plays), `source` (`track`, `playlist` or `youtube`; `vibe` only in a state stored before time-of-day periods stopped playing music, read as a single track), `playlistId`, `playlistName`, `trackId`, `order` (the playlist's track rows in play order), `trackIndex`, `shuffle`, `nextAssetId` (the track after this one, which a page may load ahead), `startedAt`, `pausedAt`, `duration` (seconds, when the playlist knows it), `volume` (0 to 1), `loop`, `crossfadeSeconds` (0 to 12, 0 is off), `setBy`, `mood` (the mood in force as `{ id, hue }`, or `null`: its tint is drawn over the map instead of the vibe's), `queue` (the items to play next, each `{ id, videoId, title, addedBy }`: never a file id), `fromQueue` (the item playing came from the queue), `resume` (`{ playlistId, playlistName }`, the playlist the table goes back to, or `null`), `playersMayQueue`, `playersSeeTitles` and `playSince` (the version the item playing started at). While `playersSeeTitles` is off (the default), a member who is not the GM is sent `null` for `title`, `playlistName`, `resume.playlistName` and the `title` and `videoId` of each queue item, except the title and video id of what a player added; the GM is always sent all of it. The `videoId` of a video that is playing is sent to everyone, as their pages play it. The same holds for the state inside the vibe settings (`vibe.settings.updated`, `GET /api/campaigns`, `GET /api/campaigns/:campaignId`). A page asks for it with `atmosphere.state.request` after every join and when it is shown again; the server answers that socket alone. Every change goes to the whole campaign. `atmosphere.audio.updated` is still sent beside it for older clients.

**The GM's controls.** `atmosphere.control` takes `{ action, playlistId?, value? }`: `play` with `playlistId` starts a playlist from its first track (in a shuffled order when the playlist is set to shuffle), and `pause`, `resume`, `next`, `previous`, `volume` (`value` 0 to 1), `crossfade` (`value` in seconds) and `shuffle` (`value` true or false) work the state. Only the GM may send it ("Only the GM can control ambient audio"); a refusal is an `error`. `atmosphere.audio.set` still puts a single track on or stops the music. Playlists themselves are made, changed and deleted over REST (`/api/campaigns/:campaignId/playlists`); changing the playing playlist keeps its track playing, and deleting it stops the music.

**Moods.** `atmosphere.control` with `{ action: 'mood', moodId }` puts one of the campaign's moods in force: the state's `mood` and, when the mood has a playlist with a track the GM may play, that playlist from its first track are written in one compare-and-set on `version`, then the campaign is sent `atmosphere.state`. The mood's weather goes onto the scene the table is on (`Map.weather`), which keeps its own wind, direction and density, and `weather:state` follows. A mood without a playable playlist leaves the music as it is, and one whose playlist is already playing keeps its place. `moodId: null` ends the mood's tint and leaves the weather and the music. A mood of another campaign is refused ("Mood not found"). A `vibe.update` leaves the mood in force (its tint stays drawn over the period's); deleting it ends it; changing its tint over REST changes `mood.hue`. The moods themselves are made, changed and deleted over REST (`/api/campaigns/:campaignId/moods`).

**Moving on.** When a track ends on a page, the page sends `atmosphere.track.ended` with the `version` and `assetId` it played. The first report of the item playing (any version since it began) moves the table on: to the queue's next item first, else to the next track of the playlist (the last wraps to the first), else to the playlist the table goes back to (`resume`), else, after a single track that does not loop, to silence. Reports from before the item began, another track, a paused track, or one that comes more than ten seconds before the track's known duration are ignored, so any number of pages may report the same end and it moves on once. The next track's `startedAt` is set a crossfade before the report, so pages that faded it in early keep playing it where they are.

**The queue.** `atmosphere.queue` takes `{ action: 'add', assetId }` or `{ action: 'add', videoId, title? }` with `at: 'next' | 'end'` (default end), `{ action: 'remove', itemId }`, `{ action: 'move', itemId, toIndex }`, `{ action: 'players', value }` and `{ action: 'titles', value }` (`playersSeeTitles`: whether players are sent the titles of the GM's music; "Only the DM can show players the titles"). The GM may do all of it; a player may add, and take out what they added, only while `playersMayQueue` is on ("The GM has not opened the queue to players"); only the GM moves items and flips the switches. An audio item must be one the sender may read, of this campaign or none ("Audio asset not found"); a video needs YouTube on and a checked id. The queue holds at most 50 items, a player at most 5 of them, a player adds at most 6 a minute, and a player's video title is cut to 120 characters; each refusal is an `error`. An add while nothing plays starts the item at once; otherwise it waits, and nothing an add does cuts the item playing. Whatever ends next (a track's end, **Next**) plays the queue's head (a looping single track does not end by itself, so the queue waits for **Next**); a playlist that ends a track while items wait plays them first and comes back at its next track (`resume`); once the queue is empty the table goes back to `resume`, then to quiet. A single track or video started with `atmosphere.audio.set` or `atmosphere.control` `youtube` over a playlist keeps the playlist's place (track and offset) in `resume`, to go on there. An `atmosphere.track.ended` counts for the item playing at any version since that item began, so an add or a move stored meanwhile does not lose it, and only the first report moves the table on. `nextAssetId` is the queue head's file (none for a video), so a player may read the item playing and the next one, and nothing further down. Items no longer playable (a file deleted, YouTube switched off) are skipped. `GET` and `POST /api/campaigns/:campaignId/atmosphere/queue` read and add for the GM over REST.

**Who hears it.** A page sends `atmosphere.listening` with `{ unlocked }` when it joins and when its sound is turned on. The GM's sockets are sent `atmosphere.listeners` with `{ listening, notListening }`, counted by player (not by page), whenever that changes and on the GM's own `atmosphere.state.request`.

**Reading the files.** A player may read a campaign's audio track only while it is the one playing or the one after it (`assetId` or `nextAssetId`), and their own uploads; any other is answered 404. The GM may read all of them.

## Error Handling

### Connection Errors

A connection with no usable sign-in is accepted, sent an `error` event with the
message `Unauthorized`, and disconnected. `connect_error` does not carry that
message: it fires when the connection could not be made at all, such as a
network failure or a browser handshake refused as coming from another site.

```javascript
// Signed out, or the sign-in has ended: told first, then disconnected.
socket.on('error', (data) => {
  if (data.message === 'Unauthorized') {
    // Not logged in - sign in again over REST, then connect again
    window.location.href = '/auth/login';
  }
});

// The connection could not be made.
socket.on('connect_error', () => {
  showConnectionError();
});
```

### Permission Errors

```javascript
socket.on('error', (data) => {
  switch (data.message) {
    case 'You do not have permission to move this token':
      alert('You can only move your own tokens');
      break;
    case 'Spectators cannot move tokens':
      alert('Spectators cannot move tokens');
      break;
    case 'Not authenticated to a campaign':
      // Re-authenticate
      socket.emit('authenticate', { campaignId: currentCampaignId });
      break;
    default:
      console.error('Error:', data.message);
  }
});
```

### Validation Errors

```javascript
socket.on('error', (data) => {
  if (data.message === 'Token position out of bounds') {
    // Revert to last valid position
    revertTokenPosition(currentToken);
  }
});
```

### Disconnection Handling

```javascript
// Removed, left, the campaign deleted, or the sign-in ended: told why first.
let accessRevoked = false;
socket.on('campaign.access.revoked', ({ reason, message }) => {
  accessRevoked = true;
  showNotice(message);
  if (reason === 'signed-out') window.location.href = '/auth/login';
  else leaveCampaign();
});

socket.on('disconnect', (reason) => {
  if (accessRevoked) return; // nothing to reconnect to
  if (reason === 'io server disconnect') {
    // The server closed the connection, after an `error` saying why.
    // socket.io does not reconnect by itself after this: check the sign-in
    // over REST, then call socket.connect() if it is still good
    checkSignIn();
  } else {
    // Network issue - auto-reconnect
    showReconnectingIndicator();
  }
});

// Every new connection, a reconnect included, starts with `connected`: join
// the campaign again there. socket.io-client 4 reports reconnects on the
// manager (socket.io.on('reconnect')), never on the socket itself.
socket.on('connected', () => {
  socket.emit('authenticate', { campaignId: currentCampaignId });
  hideReconnectingIndicator();
});
```

---

## Client Examples

### React Hook Example

```typescript
import { useEffect, useState } from 'react';
import io, { Socket } from 'socket.io-client';

export function useWebSocket(campaignId: string) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    const newSocket = io('http://localhost:4000', {
      withCredentials: true
    });

    newSocket.on('connect', () => {
      setConnected(true);
    });

    // Authenticate to campaign once the server is listening; it sends
    // `connected` again after every reconnect
    newSocket.on('connected', () => {
      newSocket.emit('authenticate', { campaignId });
    });

    newSocket.on('authenticated', (data) => {
      console.log('Authenticated as', data.role);
      setAuthenticated(true);
    });

    newSocket.on('disconnect', () => {
      setConnected(false);
      setAuthenticated(false);
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, [campaignId]);

  return { socket, connected, authenticated };
}
```

### Token Movement Hook

```typescript
export function useTokenMovement(socket: Socket | null, mapId: string) {
  const moveToken = useCallback((tokenId: string, x: number, y: number) => {
    if (!socket) return;

    socket.emit('token.move', {
      tokenId,
      mapId,
      x,
      y
    });
  }, [socket, mapId]);

  const startMove = useCallback((tokenId: string) => {
    if (!socket) return;

    socket.emit('token.move.start', {
      tokenId,
      mapId
    });
  }, [socket, mapId]);

  const endMove = useCallback((tokenId: string, x: number, y: number) => {
    if (!socket) return;

    socket.emit('token.move.end', {
      tokenId,
      mapId,
      x,
      y
    });
  }, [socket, mapId]);

  // Listen for token movements from others
  useEffect(() => {
    if (!socket) return;

    socket.on('token.moved', (data) => {
      if (data.dragging) {
        // A drag frame: draw the token where it is being carried
        updateTokenPosition(data.tokenId, data.x, data.y);
      } else {
        // A drop, or a correction after a refused one: where it now stands
        confirmTokenPosition(data.tokenId, data.x, data.y);
      }
    });

    return () => {
      socket.off('token.moved');
    };
  }, [socket]);

  return { startMove, moveToken, endMove };
}
```

---

## Testing

### A scripted client

There is no test page. A program signs in over REST like the web client does,
keeps the session cookie from the answer, and sends it with the socket
handshake. This needs Node 20 or later and `npm install socket.io-client`. Put
your own address, email and password in place of the ones shown, and use an
account you can also sign in to in the browser. The browser's own developer
console cannot do this: the app's pages refuse to load a script from another
address.

```javascript
import { io } from 'socket.io-client';

const base = 'http://localhost'; // your instance's address

// 1. Sign in over REST and keep the session cookie.
const login = await fetch(`${base}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'you@example.com', password: 'your-own-password' })
});
if (!login.ok) throw new Error(`Sign-in refused: ${login.status}`);
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

// 2. Connect with that cookie.
const socket = io(base, { extraHeaders: { cookie } });
socket.on('error', (data) => console.error('Error:', data.message));
socket.on('token.moved', (data) => console.log('Moved:', data));

// 3. Join a campaign you are a member of.
socket.on('connected', () => socket.emit('authenticate', { campaignId: 'your-campaign-id' }));

// 4. Once joined, move a token. The positions are grid squares.
socket.on('authenticated', (data) => {
  console.log('Joined as', data.role);
  const move = { mapId: 'map-id', tokenId: 'token-id' };
  socket.emit('token.move.start', move);
  socket.emit('token.move', { ...move, x: 10, y: 12 });
  socket.emit('token.move.end', { ...move, x: 10, y: 12 });
});
```

An account with two-factor authentication on answers the sign-in with
`{ "mfaRequired": true }` and needs the `POST /api/auth/mfa/verify-login` step
before the cookie is good for anything. Too many wrong passwords lock the
account (see [API_REFERENCE.md](../../docs/API_REFERENCE.md)), so do not retry
a refused sign-in in a loop.

### Multi-Tab Testing

Tabs of one browser share one session cookie, so two tabs cannot be signed in
as two people at once. Use two browsers, or one browser and a private window
of it.

1. Window 1: Login as GM
2. Window 2: Login as Player
3. Both: Open the same campaign (the page connects and authenticates)
4. Window 1: Move token → Window 2 should see update
5. Window 2: Try to pick up a token the player does not control → the page
   does not let them; a scripted `token.move.start` for it answers `error`
   "You do not have permission to move this token"
6. Window 2: Move own token → Window 1 should see update (a player cannot
   move tokens while the session is paused or has ended)

---

## Best Practices

### Client-Side

1. **Always check socket exists before emitting:**
```javascript
if (socket && socket.connected) {
  socket.emit('event', data);
}
```

2. **Handle reconnection:**
```javascript
// `connected` arrives on the first connection and after every reconnect
socket.on('connected', () => {
  // Re-authenticate to campaign
  socket.emit('authenticate', { campaignId });
});

socket.on('authenticated', () => {
  // Re-sync game state
  fetchCurrentGameState();
});
```

3. **Throttle rapid input yourself:**
```javascript
// The server passes on at most one token.move per 16 ms from a connection and
// merges the rest into the latest; past 150 a second from one user it drops
// frames without an answer. Send no more than about 60 a second.
let lastFrameAt = 0;
function onMouseMove(event) {
  const now = performance.now();
  if (now - lastFrameAt < 16) return;
  lastFrameAt = now;
  socket.emit('token.move', { tokenId, mapId, x: square.x, y: square.y });
}
```

4. **Optimistic UI updates:**
```javascript
function dropToken(tokenId, x, y) {
  // Update UI immediately
  updateTokenPositionLocally(tokenId, x, y);

  // Send to server
  socket.emit('token.move.end', { tokenId, mapId, x, y });

  // The drop's token.moved comes back to the sender too, with the stored
  // position. Drag frames (token.move) are never sent back to their sender.
}
```

5. **Clean up listeners:**
```javascript
useEffect(() => {
  socket.on('event', handler);

  return () => {
    socket.off('event', handler);
  };
}, []);
```

### Server-Side

1. **Always validate permissions, from the socket and the database, never from the payload:**
```typescript
import { canControlToken, canReadMap } from '../services/permissions';

// socket.role and socket.userId were set by the server when the socket
// authenticated. A player may read only the campaign's current map, and a
// spectator controls nothing, even a token still naming them.
if (!canReadMap(socket.role, mapId, map.campaign.currentMapId)) {
  socket.emit('error', { message: 'Map not found' });
  return;
}
if (!canControlToken(socket.role, token.controlledBy, socket.userId)) {
  socket.emit('error', { message: 'You do not have permission to move this token' });
  return;
}
```

2. **Validate data:**
```typescript
// token.move.end answers a bad drop with an error. A drag frame is dropped
// without an answer, since it can arrive 60 times a second.
if (!Number.isInteger(x) || !Number.isInteger(y)) {
  socket.emit('error', { message: 'Invalid token move data' });
  return;
}
```

3. **Use throttling for rapid events:**
```typescript
import { throttle } from '../../utils/throttle';

const handler = throttle((socket, data) => {
  // Process event
}, 16); // 60fps
```

4. **Broadcast patterns:**
```typescript
// Exclude sender
socket.to(campaignId).emit('event', data);

// Include sender
io.to(campaignId).emit('event', data);
```

---

## Event Inventory

Every event the server listens for or emits. **This table is generated** from
the handlers in `backend/src/websocket/` — do not edit it by hand:

```bash
python3 scripts/websocket-events.py --write     # refresh it
python3 scripts/websocket-events.py --check     # fail if it is behind
```

It exists because the hand-written catalogue this replaced fell about half a
protocol behind: fog, walls, lights and map pings had no entry at all, while
token movement had two hundred lines. The sections above cover the handshake
and one subsystem in depth; this covers everything, shallowly.

Payload shapes are not generated. For those, read the handler named in the
right-hand column.

<!-- BEGIN GENERATED EVENTS -->

_Who may send it is read from the shared permission predicates each handler calls; the handler itself is authoritative._

### Client → server

| Event | Who may send it | What it does |
| --- | --- | --- |
| `affliction.advance` | GM only | the GM steps a creature's disease or poison on, after a long rest or a repeated save. |
| `affliction.apply` | GM only | the GM puts a disease, poison or madness on characters or tokens. |
| `antimagic.list` | GM only | The DM asks what pauses in each area where no magic works (services/antimagic.ts). |
| `area.move` | GM and players | its caster moves an area that moves (Flaming Sphere 30 ft as a bonus action, rams; Moonbeam 60 ft as an action, passes over creatures) along a straight line (AreaMoveSchema, services/areaMove.ts); answered with where it stopped, whom it rammed and `reach` (`feet`, `cost`). |
| `area:add` | Any member | Place a spell area on a map: the GM, or a player while Players may draw is on and the session is live. |
| `area:clear` | Any member | Clear a map's areas: the GM every one, a player their own; never a spectator. |
| `area:remove` | Any member | Erase one area: the GM any, a player their own, at any time. |
| `areas:request` | Any member | Any campaign member asks for a map's areas, on (re)join and on opening a map. |
| `atmosphere.audio.set` | GM only | GM queues or stops ambient audio for all players. |
| `atmosphere.control` | GM only | the GM plays a playlist, puts a mood in force or works the player. |
| `atmosphere.listening` | Any member | a member's page says whether its sound is unlocked { unlocked }. |
| `atmosphere.queue` | Any member | add to, take from, reorder or open the music queue (Mistwarden). |
| `atmosphere.state.request` | Any member | a member asks for the now-playing state and the server's clock, after joining or waking. |
| `atmosphere.track.ended` | Any member | any member's player finished the track { version, assetId } or video { version, videoId }. |
| `authenticate` | Any member | — |
| `breath.out` | GM only | the GM marks the creature on a token as out of breath: an effect that counts its last rounds. |
| `character.die.grant` | Any member | CHARACTER.DIE.GRANT: a 5E character's feature grants its die (Bardic Inspiration) to a character of the same campaign. |
| `character.form.options` | Any member | CHARACTER.FORM.OPTIONS: the creatures the character's transforming feature allows now; the character's owner or the GM, never a spectator. |
| `character.form.revert` | Any member | CHARACTER.FORM.REVERT: back to the character's own shape; of a feature the character's owner or the GM, of a spell the GM or whoever runs its caster, never a spectator. |
| `character.form.start` | Any member | CHARACTER.FORM.START: the character takes a creature's shape from the Creature Library, by a feature use or a spell; the character's owner or the GM, never a spectator. |
| `character.form.view` | Any member | CHARACTER.FORM.VIEW: the form and its values over the sheet; whoever reads the sheet whole (services/sheetHp.ts sheetReadRule). |
| `character.hitdice.spend` | Any member | spend one 5E hit die. |
| `character.hp.temporary` | Any member | CHARACTER.HP.TEMPORARY: the character takes `temporary` temporary hit points in place of any it has. |
| `character.hp.update` | Any member | — |
| `character.lasting.end` | GM only | the GM ends lasting changes on a character. |
| `character.lasting.give` | GM only | the GM gives a 5E character a lasting change: a drain, a curse, a boon (services/lastingChanges.ts). |
| `chase.add` | GM only | the GM takes more creatures into the chase (ChaseAddSchema). |
| `chase.complication` | GM only | the GM rolls on the chase's table for the next creature, or types the die; answered with `text`, `roll` and the `stepId` that waits (ChaseComplicationSchema). |
| `chase.edit` | GM only | the GM sets a creature's numbers, its way out, who knows of it, what helps it, the distances, the table or the note by hand (ChaseEditSchema). |
| `chase.end` | GM only | the GM ends the chase; with `fight` those still in it go into a fight in the same order (ChaseEndSchema). |
| `chase.endTurn` | Any member | a creature's turn ends: its sprint's check, what is in the way of the next one and, at the round's end, who gets away (ChaseEndTurnSchema). |
| `chase.escape` | GM only | the GM has one that flees try to get away now (ChaseOneSchema). |
| `chase.initiative` | Any member | a creature's initiative for a chase without a fight, rolled or typed (ChaseInitiativeSchema). |
| `chase.move` | Any member | a creature goes on its turn, with `sprint` its speed once more; answered with the `feet` it went and has left (ChaseMoveSchema). |
| `chase.remove` | GM only | the GM takes a creature off the list (ChaseOneSchema). |
| `chase.request_state` | Any member | a member asks for the chase as it is, on load and after a reconnect; answered with chase.state. |
| `chase.search` | Any member | one that follows uses its action to look for who flees; answered with its Perception `total` (ChaseSearchSchema). |
| `chase.settle` | GM only | the GM's word on a step that waits: dropped, asked, decided or applied (ChaseSettleSchema). |
| `chase.start` | GM only | the GM starts a chase from tokens or sheets: who flees, who follows, the distances, speeds and the table of complications (ChaseStartSchema). |
| `chase.undo` | Any member | the last step is taken back: any by the GM, by a player their own move while nothing came after it (ChaseUndoSchema). |
| `chat.message` | Any member | User sends chat message. |
| `check.answer` | GM and players | a creature's one roll for a request, made on the server or with the d20 rolled at the table (`face`), by its player or the DM (CheckAnswerSchema); answered with `total` and `rollId`, and `success` where the DM shows the DC. |
| `check.close` | GM only | the DM ends a request with what was rolled, or withdraws it (CheckCloseSchema); answered with the `request` as it ended. |
| `check.request` | GM only | the DM asks characters or tokens for an ability check, a skill check (with another ability if named) or a saving throw, with or without a DC (CheckRequestSchema); answered with the `request` as `check.state` sends it. |
| `check.roll` | GM and players | a skill check for a token, rolled on the server for its player or the DM; for Perception, `targetTokenId` counts the light on that token's square and the map's scene conditions on sight (CheckRollSchema); answered with `total`, `rollId`, `mode` and `reasons`; a `medicine` check on a dying character's token besides with `firstAid` (`stable`, which is then on its sheet, `failed` or `outOfReach`). |
| `combat.apply` | GM only | the GM accepts a resolved event: its damage goes on (CombatEventIdSchema). |
| `combat.damage` | GM and players | the damage of a hit that stopped before it (`stopAfterHit`), with what is added to it, by the actor's player or the GM; answered once (CombatDamageAnswerSchema). |
| `combat.request` | GM and players | an attack on one target, saves of several, darts that hit by themselves, or a cast with neither: healing, an effect, a cast only told (CombatRequestSchema); in a fight it takes its part of the turn; answered `{ ok, eventId, groupId }`, with a `warning` where the rules speak against it, or refused with `anyway: true` where the same request may be sent again with it, with `range: true` too where it is to be sent again with `beyondRange: true` instead. |
| `combat.resolve` | GM only | the GM resolves an event at once, rolling every save still pending and a waiting hit's own damage (CombatEventIdSchema). |
| `combat.save` | GM and players | a pending save answered by its creature's player or the GM: roll it, a d20 rolled at the table, or let it fail (CombatSaveAnswerSchema). |
| `combat.spare` | GM only | the GM corrects whom Sculpt Spells spares from a cast that is not applied yet (CombatSpareSchema). |
| `combat.undo` | GM only | the GM takes back what an applied event did to one target or to all, or puts it on `again` (services/takeBack.ts; CombatUndoSchema). |
| `concentration.dismiss` | Any member | CONCENTRATION.DISMISS: the oldest concentration save owed taken off unrolled (rolled at the table by hand, or not wanted). |
| `concentration.roll` | Any member | CONCENTRATION.ROLL: the oldest Constitution save the 5E character owes for damage taken while concentrating (utils/concentrationSaves.ts), rolled on the server and logged as any roll: 1d20 plus the sheet's Constitution save, in `mode` (the roller's pick), for the token `tokenId` on `mapId` where given (masked or secret as that token's own rolls are, services/dice.ts) and secret with `secret`. |
| `condition.source` | GM only | the GM says which creature a Charmed or Frightened condition ticked by hand comes from, or that none does. |
| `contest.roll` | GM and players | one side of a contest rolls its check on the server (ContestRollSchema). |
| `contest.start` | GM and players | start a Grapple or Shove contest, or an optional one the campaign's rules have (`disarm`, `overrun`, `climb`, a shove `aside`), against a creature on the same map, at most one size larger (ContestStartSchema); a player is refused a larger one, the GM's answer carries a `warning`; `slot: 'bonus'` where something done this turn opened it (`economy.open`). |
| `deathSave.accept` | Any member | DEATHSAVE.ACCEPT: apply a death save outcome the server proposed in `suggest` mode (`proposalId`, an id from `deathSave.proposals`). |
| `deathSave.dismiss` | Any member | DEATHSAVE.DISMISS: an open proposal (`proposalId`) declined: dropped unapplied, for the owner and the GM alike. |
| `deathSave.proposals.request` | Any member | DEATHSAVE.PROPOSALS.REQUEST: the open proposals of a character, sent back as `deathSave.proposals` to this socket alone, for its owner or the GM. |
| `deathSave.propose` | Any member | DEATHSAVE.PROPOSE: the sheet changed the hit points itself (a save, not character.hp.update) in `suggest` mode, and this keeps what that change proposes, as character.hp.update keeps its own: `reason` damage or critical at 0 hit points, healed from 0. |
| `deathSave.roll` | Any member | DEATHSAVE.ROLL: a 5E character at 0 hit points makes a death saving throw. |
| `deathSave.turn` | Any member | DEATHSAVE.TURN: a fortune die (the table rule `fortuneDice`) turns the failed death save just rolled into a success (services/fortuneSave.ts). |
| `dice.clearHistory` | GM only | GM clears dice roll history (GM-only). |
| `dice.hand` | Any member | the characters whose sheet has Roll real dice on here, all of them each time (services/realDice.ts). |
| `dice.roll` | GM and players | User rolls dice Validates expression, calculates result, saves to database, and broadcasts. |
| `door.knock` | GM only | Knock cast on a door (services/doorLocks.ts): a mundane lock is unlocked, an Arcane Lock suppressed for 10 minutes. |
| `door.notice` | GM only | who would notice a secret door in passing, as trap.notice tells it of a trap (DoorNoticeSchema); only answers. |
| `door.try` | Any member | a player's creature beside a locked door of the current map forces it or picks it against its DC (DoorTrySchema, services/doorTry.ts). |
| `drawing:add` | GM, or a player while **Players may draw** is on and the session is live | Draw on a map: the GM, or a player while Players may draw is on and the session is live. |
| `drawing:clear` | GM only | GM erases every drawing on one layer of a map, the markup layer so far, or one member's. |
| `drawing:clear_mine` | GM, or the drawing's player | Erase every drawing of the sender's on a map's markup layer, at any time; never a spectator. |
| `drawing:preview` | GM, or a player while **Players may draw** is on and the session is live | One frame of a stroke on its way, or of the laser pointer, from someone who may draw there now; nothing is stored. |
| `drawing:remove` | GM, or the drawing's player | Erase one drawing: the GM any, a player their own, at any time. |
| `drawings:request` | Any member | Any campaign member asks for a map's drawings, on (re)join and on opening a map. |
| `economy.equip` | GM and players | change equipment, at the cost the campaign's rules set; the server reads the cost (EconomyEquipSchema); answered with the economy, the cost, whether a slot was marked, and a warning. |
| `economy.set` | GM and players | change a token's economy by hand (the feet moved only the GM while the movement rule is on), the kind of move (walk, climb, swim, fly, burrow), give back what an attack or cast took (`undo` with its event's id), or (the GM) mark it surprised (EconomySetSchema); answered with the new economy, and after an `undo` of a move that cost ki with `ki: true`. |
| `economy.use` | GM and players | take a standard action for a token in the fight, stand it up from prone, free its action again (`actionSurge`), ready a spell (`spell`), or begin and go on with a casting time of a minute or more (`castLong`, `castOn`) (validators/economy.ts EconomyUseSchema); Help may name the enemy and the ally who attacks it, or the ally it helps (`help`, `targetTokenId`, `allyTokenId`); answered with the new economy. |
| `effect.accept` | GM only | the GM puts a player's proposed effect in force. |
| `effect.apply` | Any member | put an effect on characters or tokens. |
| `effect.defied` | GM only | the DM says that a creature acted against its geas (services/spellResults.ts): 5d10 psychic damage, once in 24 hours. |
| `effect.dispel` | Any member | Dispel Magic on one spell effect (services/effectDispel.ts). |
| `effect.end` | Any member | end an effect, or decline a player's proposal. |
| `effect.escape` | GM and players | a creature spends its action on the check that frees it from an effect or a grapple (EffectEscapeSchema, services/escape.ts); the server rolls (or takes the `typed` total thrown by hand, after `ask` answered `{ ok: true, expression }`), a success ends the effect; answered with whether it is free and the total. |
| `effect.giveBack` | Any member | the one who controls a creature through an effect (Dominate Person), or the GM, hands it back now. |
| `effect.hide` | GM only | the GM marks an effect DM only, or shows it to the table again. |
| `effect.mark` | Any member | move an effect's mark (Hunter's Mark) to another creature. |
| `effects.request_state` | Any member | a client asks for the effects it may see. |
| `encounter.dismiss` | GM only | the GM closes the open encounter without a fight; its pairs are told again only once they lost sight of each other (EncounterDismissSchema). |
| `encounter.join` | GM only | the GM adds creatures to the fight that runs, as encounter.start does before one: shown, added, marked and rolled for; nobody in it already is marked (EncounterStartSchema). |
| `encounter.reset` | GM only | the GM has everyone in sight told anew. |
| `encounter.start` | GM only | the GM makes a fight ready in one step: shows the hidden creatures named, adds all to the order, marks who is surprised, rolls for those no player rolls for and asks the other players for initiative (EncounterStartSchema); answered with what was done and what `failed`. |
| `event.prompt.close` | GM only | the GM is done with a card, `{ id }`: it goes from every GM's page; with `apply: true` the creatures its `boons` name first get what their summoner's features give. |
| `exploration:request` | Any member | what this user has explored on a map. |
| `exploration:reset` | GM only | GM forgets every player's explored areas on a map. |
| `exploration:reveal` | Any member | a player's vision covered these parts of the map's raster (utils/exploredParts.ts), as runs; remember them (a GM names a player with userId to record theirs). |
| `feature.chance` | Any member | use a feature that works by chance (Divine Intervention: percentile dice at or below the cleric level) (FeatureChanceSchema); the server rolls, spends the use and its action, and after a success holds the feature back for its days; answered with `success`, `rolled` and `atMost`. |
| `feature.heal` | Any member | use a feature that heals (Lay on Hands, Preserve Life, Second Wind, Wholeness of Body) on the character or creatures it is sent (FeatureHealSchema); its points or use and its action are spent and the healing given at once; answered with what was spent and, where the sender may know it, what each creature gained. |
| `feature.use` | Any member | use a feature whose effect says what it does, by `do`: `trade` points or uses for a spell slot, or a slot for them, `spend` so many points of a price that is chosen, `order` an ally to act at once, `place` its aura or area at a point, `study` a creature's defenses (`shown`), `make` an item, `rollAhead` its dice and `spendAhead` one of them on another's roll (FeatureUseSchema); its price and its action are spent with what it does, and nothing takes a use back: the DM puts it right on the sheet; `spend`, `place` and `rollAhead` take `typed`, what real dice showed, and `rollAhead` with `ask` only answers the dice as `expression`; answered with `{ ok: true }` and what that use tells. |
| `fog:operation` | GM only | GM applies a fog operation (reveal/hide cells). |
| `fog:request_state` | Any member | Any campaign member requests current fog state on (re)join. |
| `initiative.add` | GM only | GM adds a token to the combatant list. |
| `initiative.ask.all` | GM only | the GM asks the players of every combatant without a value to roll initiative, before the fight starts; answered with `asked` and `unasked`. |
| `initiative.end` | GM only | GM ends combat and clears all state; with `beforeStart`, only an order whose fight has not begun. |
| `initiative.endTurn` | GM and players | the acting combatant's GM or controlling player ends its turn; a stale or repeated `turnId` ends nothing. |
| `initiative.lair.set` | GM only | GM says that a creature in the order is in its lair, or is not, and with `mapId` that the scene is its lair; only GMs are sent the change. |
| `initiative.lair.use` | GM only | GM marks the lair action used on count 20; the same as the round before is answered with a `warning`. |
| `initiative.next` | GM only | GM advances to the next combatant; with `turnId`, only while that turn is the one now. |
| `initiative.nextRound` | GM only | GM ends the acting combatant's turn and starts the next round at the top of the order. |
| `initiative.previous` | GM only | GM moves the marker one combatant back; nothing is undone. |
| `initiative.remove` | GM only | GM removes a token from the combatant list. |
| `initiative.reorder` | GM only | GM drags combatants into a custom order. |
| `initiative.request_state` | Any member | Client requests current state on (re)connect; with it come the open asks for initiative and, to a GM, the open encounter, a long rest broken off and the pace of the last travel. |
| `initiative.roll` | GM, or the token's player: once the GM has put it in the order, before the fight starts, once each time it joins the order | roll initiative for a token using a dice expression. |
| `initiative.rollGroup` | GM only | GM rolls for several tokens at once, one roll for identical creatures; the groups are in the GM's answer alone. |
| `initiative.set` | GM only | GM manually sets a token's initiative value. |
| `initiative.start` | GM only | GM begins combat (round 1, first combatant active); `surprised` names who is surprised; with `beforeStart`, only an order whose fight has not begun. |
| `item.ammo.recover` | Any member | the minute's search after the battle: half the ammunition each row fired comes back (AmmoRecoverSchema); answered with what came back. |
| `item.ammo.spend` | Any member | one attack with a weapon that has the ammunition property fires a piece (AmmoSpendSchema); answered with the row spent from, what is left, and a warning when none was left. |
| `item.burning` | Any member | how many minutes each light of the character's gear still burns (ItemBurningSchema): `{ ok: true, left: { torch, candle, lamp, lantern } }`, `left` empty where the campaign counts no time. |
| `item.charges.cast` | Any member | cast a spell from a wand or staff, its charges spent (ChargesCastSchema); answered with the level, the save DC and attack bonus it uses, and what is left. |
| `item.drunk` | Any member | a potion the sheet has used up was drunk (ItemDrunkSchema). |
| `item.identify.ask` | Any member | the character's owner alone asks the DM what an item in its inventory is (IdentifyAskSchema); answered with `asked` alone, whatever the item is. |
| `item.scroll.read` | Any member | read a Spell Scroll, the ability check rolled on the server where the spell is above the reader's slots, or taken from `typed` where the table rolls real dice (ScrollReadSchema); with `look: true` only how it would be read, nothing rolled or used up; answered with the reading and whether the scroll is used up. |
| `item.use` | Any member | use a healer's kit (a dying creature is stable, one use spent) or antitoxin (advantage on saves against poison for an hour, one vial spent), or a healing potion (the server rolls it, or takes `typed`; the action, within 5 feet), on the character or a creature it is sent, or an injury poison on a `weapon` or ammunition of the same inventory (the action and one dose), or read a Manual or Tome (its score 2 higher on the sheet, the book used up), set a hunting trap as a trigger on the user's square, bind a creature with manacles, rope or chain, anchor with a climber's kit, or leave a hooded lantern, a torch, a candle or a lamp `lit` or `out`, the lantern also `hooded` (`light`) (ItemUseSchema); sent again with its `requestId` it is answered as the first time, with `repeated: true`; answered with whether it did anything, what was spent and what is left. |
| `lair.regional.get` | GM only | GM asks for the regional effects of the lairs on a map, with what each lets roll. |
| `lair.regional.roll` | GM only | GM rolls what a regional effect names, dice or a chance, in secret. |
| `light:add` | GM only | GM places a single light source. |
| `light:remove` | GM only | GM removes a light source by id. |
| `light:update` | GM only | GM updates a light source (position, radius, color, enabled, etc.). |
| `lights:replace` | GM only | GM bulk-replaces all light sources. |
| `lights:request` | Any member | Any campaign member requests current light sources on (re)join. |
| `map.change` | GM only | GM switches to a different map. |
| `map.ping` | Any member | user points at a location. |
| `presence.request` | Any member | — |
| `reaction.resolve` | GM and players | the holder's player or the DM uses a reaction card or lets it pass (ReactionResolveSchema). |
| `reactions.request_state` | Any member | the open reaction cards, contests, the DM's Turn Undead cards and event prompts, save prompts, roll requests (services/rollRequests.ts), Stealth totals (services/stealth.ts), rest cards (services/restOffers.ts) and combat events (open, or of the fight's round; services/combatEvents.ts) of this member, sent again after a reload. |
| `ready.fire` | GM only | the DM says a readied trigger happened, and the token's player is offered the reaction (ReadyFireSchema). |
| `rest.decline` | Any member | "Not now" on the card the DM's rest sent (`{ offerId }`), by who plays the character. |
| `rest.wake` | Any member | a creature asleep in a broken long rest wakes (RestWakeSchema, services/nightWatch.ts): one or all by the DM's word, or one by the action of the creature `tokenId` beside it, which a player names; answered with who woke. |
| `siege.step` | GM and players | the next step of a siege weapon, by a creature beside it: load, aim, or fire at a target (SiegeStepSchema). |
| `siege.undo` | GM and players | the weapon's last step taken back: the DM any, a player their own that is no shot (SiegeUndoSchema). |
| `spirit_layer.style_change` | GM only | GM changes the realm atmosphere style. |
| `spirit_layer.toggle` | GM only | GM toggles spirit layer visibility for the campaign. |
| `spirit_layer.token.toggle` | GM only | GM toggles visibility of a specific token. |
| `stealth.ask.party` | GM only | the DM asks every player's character on the map shown for its own Stealth check, with no DC, as `check.request` does (StealthAskPartySchema); answered with the `request`, whose `unasked` are the DM's to roll. |
| `stealth.clear` | GM and players | a token hides no longer: its total is forgotten, by its player or the DM; the DM without `tokenId` clears every one, or with `party` those of the party's side on the map shown (StealthClearSchema). |
| `stealth.compare` | GM only | each hidden token's total against the passive Perception of every opponent on the map shown, the light on it as that opponent sees it and the map's scene conditions on sight counted, by their labels in an opponent's `reasons`; `hints` names those on hearing, which are not counted; on a map with dynamic lighting `inView` marks an opponent that sees the hidden one clearly, and `hiddenBy` names the feature that lets it hide there (PerceptionSchema); only answers. |
| `stealth.roll` | GM and players | a token's Dexterity (Stealth) check, rolled on the server for its player or the DM, always secret, and its total kept for the comparison (StealthRollSchema); answered with `total` and `rollId`. |
| `stealth.roll.group` | GM only | the DM rolls Stealth for up to 100 tokens of the map shown, each its own roll, secret and kept (StealthRollGroupSchema); answered with `rolls` and, for each it could not roll for, `failed`. |
| `surprise.suggest` | GM only | the combatants that notice no opponent, as `initiative.start` takes them in `surprised`, and those whose passive Perception is unknown; `reasons` names the scene conditions counted (PerceptionSchema); only answers. |
| `time.pass` | GM only | the GM lets time pass outside a fight. |
| `token.creature.get` | GM only | the GM asks what a creature's stat block gives in combat and what of it is left. |
| `token.creature.update` | GM only | the GM changes a creature's state by hand. |
| `token.damage` | GM only | the GM deals typed damage to a token without a sheet. |
| `token.fact.share` | GM only | the GM shares one fact of a creature's stat block with the players, or takes it back. |
| `token.facts.get` | GM only | the GM asks which facts of a creature may be shared with the players. |
| `token.fall` | GM only | the GM lands a fall the server told of, lets a creature fall, or takes a fall back. |
| `token.move` | GM, or the token's player while the session is live | — |
| `token.move.end` | GM, or the token's player while the session is live | User finishes dragging (final position) Updates database and broadcasts to campaign  `with` names the other tokens dropped in the same action (several selected), each with its own square: they are written with it or, where any one is refused, none is. |
| `token.move.start` | GM, or the token's player while the session is live | User begins dragging a token Validates permission and broadcasts to campaign |
| `token.push` | GM and players | forced movement: push or pull a token N feet from a creature or a point (ForcedMoveSchema, services/forcedMove.ts); answered with where it stopped and why. |
| `token.teleport` | GM and players | move a token by a spell, with no path between (TeleportSchema, services/teleport.ts); answered with the check, or refused with its reason. |
| `token.unseat` | GM only | the GM brings a rider off its mount, asks it for the save to stay on, or puts one back that came off. |
| `trap.disarm` | GM only | the total of a check to disarm or dispel a trap: at its DC it is disabled; below, it stays armed, or goes off at the creature with `setsOff` (TrapDisarmSchema). |
| `trap.notice` | GM only | who would notice a trap in passing: each character's passive Perception, the light on the trap's square as it sees it, its distance and whether a wall lies between (TrapNoticeSchema); only answers. |
| `trap.sense` | GM only | Find Traps cast by a creature: the armed traps within 120 feet with no wall between, and a line to read out with their general nature alone (TrapSenseSchema); only answers. |
| `trap.state` | GM only | a trap found or hidden again, disabled or armed again (TrapStateSchema). |
| `travel.pace.clear` | GM only | the GM forgets the pace of the last travel (services/travelPace.ts); answered with whether one was kept. |
| `trigger.fire` | Any member | The DM sets a trigger off by hand: a Glyph of Warding on a chest or a book opened, which the map does not know of. |
| `trigger.resolve` | Any member | The DM answers a fired trigger's card: `resolve` deals its dice and save by the Attack and damage automation, `skip` lets it pass. |
| `undead.turn` | GM and players | a cleric's Turn Undead, or a paladin's Turn the Unholy (`feature`), by the token's player or the DM (UndeadTurnSchema); answered before the undead are looked for, the same whatever is there; `repeated: true` where it only repeats the last request and does nothing. |
| `undead.turn.resolve` | GM only | the DM answers a Turn Undead card: roll the saves, less the creatures left out, or let it pass (UndeadTurnResolveSchema). |
| `undead.weakness` | GM only | the DM says sunlight, running water or a stake befalls a creature (UndeadWeaknessSchema); answered with what it did. |
| `undo.take` | Any member | takes the step `id` back, or with `again` does it again. |
| `vibe.update` | GM only | GM changes the time of day (the current vibe period). |
| `wall.attack` | GM and players | a creature attacks a door or a wall piece with hit points (WallAttackSchema). |
| `wall.attack.damage` | GM and players | what the damage dice of such a hit showed, its d20 typed before (WallAttackDamageSchema). |
| `wall.damage` | GM only | the DM damages a door or a wall piece with hit points, or puts on a hit that waits for them (WallDamageSchema). |
| `wall.dismiss` | GM only | the DM lets a hit go that waits for them: nothing of it lands (WallDismissSchema). |
| `wall:add` | GM only | GM adds a single wall segment. |
| `wall:remove` | GM only | GM removes a wall segment by id. |
| `wall:update` | GM; a player may toggle an unlocked door | Update a wall segment; a player may only open or close an unlocked door, and cannot move it. |
| `walls:replace` | GM only | GM bulk-replaces all wall segments. |
| `walls:request` | Any member | Any campaign member requests current wall segments on (re)join. |
| `weather:request` | Any member | the weather of a map and its sheltered areas, as far as the asker may know of them: answered with weather:state. |

### Server → client

_Sent to: map readers are every member while the map is the one the campaign is showing, and only the GM's sockets for any other map. Members the handler picks are chosen one by one, by what each may be sent. The sender is the socket whose event is being answered, or the one that has just connected; one socket is a single connection a helper is handed, such as one being signed out._

| Event | Sent to | Emitted from |
| --- | --- | --- |
| `ammo.offer` | The GM and the tokens' players | `itemUse.ts` |
| `antimagic.state` | Members the handler picks | `antimagic.ts` |
| `area.damage` | Members the handler picks | `areaZones.ts` |
| `area:added` | Map readers, as their role sees it | `mapAreas.ts` |
| `area:removed` | Map readers, as their role sees it | `mapAreas.ts` |
| `areas:cleared` | Map readers, as their role sees it | `mapAreas.ts` |
| `areas:state` | Map readers, as their role sees it; the sender | `areas.ts` |
| `asset.framing.updated` | Members the handler picks | `assets.ts` |
| `atmosphere.audio.updated` | The campaign | `nowPlaying.ts` |
| `atmosphere.listeners` | Members the handler picks | `atmosphere.ts` |
| `atmosphere.state` | Members the handler picks; one socket | `nowPlaying.ts` |
| `authenticated` | The sender | `events.ts` |
| `calendar.updated` | Members the handler picks; the campaign | `calendar.ts` |
| `campaign.access.revoked` | One socket | `utils.ts` |
| `campaign.dm.transferred` | The campaign | `campaigns.ts` |
| `campaign.gm.transferred` | The campaign | `campaigns.ts` |
| `campaign.role.changed` | The campaign | `campaigns.ts` |
| `campaign.settings.updated` | The campaign | `campaigns.ts` |
| `character.died` | Members the handler picks | `deathNotice.ts` |
| `character.form.ended` | Members the handler picks | `transform.ts` |
| `character.form.started` | Members the handler picks | `transform.ts` |
| `character.hp.updated` | Members the handler picks | `sheetHp.ts` |
| `character.lasting.closed` | Members the handler picks | `lastingChanges.ts` |
| `character.lasting.offer` | Members the handler picks | `lastingChanges.ts` |
| `character.updated` | Members the handler picks | `utils.ts` |
| `chase.state` | One socket | `chaseView.ts` |
| `chat.message` | Members the handler picks | `chat.ts` |
| `chat.system` | Members the handler picks; the campaign | `utils.ts` |
| `check.answered` | Members the handler picks | `rollRequests.ts` |
| `check.over` | Members the handler picks | `rollRequests.ts` |
| `check.prompt` | Members the handler picks; the sender | `economy.ts` |
| `check.state` | Members the handler picks; the sender | `economy.ts` |
| `combat.area` | Members the handler picks | `combatEvents.ts` |
| `combat.cleared` | The campaign | `practiceCampaign.ts` |
| `combat.event` | Members the handler picks; the sender | `economy.ts` |
| `combat.save.prompt` | The GM and the tokens' players; the sender | `economy.ts` |
| `concentration.result` | Members the handler picks | `characters.ts` |
| `connected` | The sender | `events.ts` |
| `contest.state` | The GM and the tokens' players; the sender | `economy.ts` |
| `creature.reducedToZero` | Members the handler picks | `featureKill.ts` |
| `deathSave.prompt` | Members the handler picks | `deathSavePrompt.ts` |
| `deathSave.proposals` | Members the handler picks; the sender | `characters.ts` |
| `deathSave.result` | Members the handler picks | `characters.ts` |
| `dice.historyCleared` | The campaign | `dice.ts` |
| `dice.rolled` | Members the handler picks; the campaign | `dice.ts` |
| `dice.rolled.secret` | Members the handler picks | `dice.ts` |
| `documents.changed` | One user's sockets; the campaign | `campaignDocuments.ts` |
| `door.noticed` | Members the handler picks | `trapDetection.ts` |
| `drawing:added` | Map readers, as their role sees it | `drawings.ts` |
| `drawing:previewed` | Members the handler picks | `drawings.ts` |
| `drawing:removed` | Map readers, as their role sees it | `drawings.ts` |
| `drawings:cleared` | Map readers, as their role sees it | `drawings.ts` |
| `drawings:state` | Map readers, as their role sees it; the sender | `drawings.ts` |
| `effect.hook` | Members the handler picks; the GM and the tokens' players | `areaZones.ts` |
| `effects.state` | Members the handler picks | `effects.ts` |
| `encounter.attack` | Members the handler picks | `encounters.ts` |
| `encounter.closed` | Members the handler picks | `encounters.ts` |
| `encounter.near` | Members the handler picks; one socket | `encounters.ts` |
| `encounter.spotted` | Members the handler picks; one socket | `encounters.ts` |
| `event.prompt` | Members the handler picks; the sender | `economy.ts` |
| `event.prompt.close` | Members the handler picks | `eventPrompts.ts` |
| `exploration:state` | Map readers; members the handler picks; the sender | `exploration.ts` |
| `fog:cells` | Members the handler picks; the sender | `fog.ts` |
| `fog:updated` | Members the handler picks; the sender | `fog.ts` |
| `gallery.changed` | One user's sockets; the campaign | `campaignGallery.ts` |
| `gallery.shown` | One user's sockets | `campaignGallery.ts` |
| `initiative.ask` | Members the handler picks | `initiativeAsks.ts` |
| `initiative.lair` | Members the handler picks | `lairTurn.ts` |
| `initiative.legendary` | Members the handler picks | `lairTurn.ts` |
| `initiative.missing` | Members the handler picks | `initiativeAsks.ts` |
| `initiative.state` | Members the handler picks | `initiative.ts` |
| `invitation.received` | One user's sockets | `campaigns.ts` |
| `item.burning` | The GM and the tokens' players | `timePassing.ts` |
| `item.curse.notice` | Members the handler picks | `itemCurses.ts` |
| `item.curse.revealed` | Members the handler picks | `itemCurses.ts` |
| `item.identify.asked` | Members the handler picks | `itemSecrets.ts` |
| `item.secrets.changed` | Members the handler picks | `itemSecrets.ts` |
| `lair.regional` | Members the handler picks | `regionalEffects.ts` |
| `light:added` | Map readers, as their role sees it | `lights.ts` |
| `light:removed` | Map readers, as their role sees it | `lights.ts` |
| `light:updated` | Map readers, as their role sees it | `lights.ts` |
| `lights:replaced` | Map readers, as their role sees it; the sender | `lights.ts` |
| `map.changed` | Members the handler picks | `shared.ts` |
| `map.deleted` | Map readers | `maps.ts` |
| `map.pinged` | Map readers | `pings.ts` |
| `map:difficult:updated` | Map readers | `maps.ts` |
| `map:pinned` | Members the handler picks | `maps.ts` |
| `map:scene:updated` | Members the handler picks | `maps.ts` |
| `map:settings:updated` | Map readers | `maps.ts` |
| `pong` | The sender | `events.ts` |
| `presence.state` | The campaign; the sender | `events.ts` |
| `reaction.offer` | The GM and the tokens' players; the sender | `economy.ts` |
| `reaction.resolved` | The GM and the tokens' players | `reactions.ts` |
| `rest.night` | Members the handler picks; one socket | `nightWatch.ts` |
| `rest.offer` | One socket; the sender | `economy.ts` |
| `rest.over` | One socket | `restOffers.ts` |
| `roster.updated` | Members the handler picks; one user's sockets; the campaign | `utils.ts` |
| `scores.changed` | One user's sockets | `campaignScores.ts` |
| `session.ended` | The campaign | `sessionEnd.ts` |
| `session.paused` | The campaign | `campaigns.ts` |
| `session.resumed` | The campaign | `campaigns.ts` |
| `session.started` | The campaign | `campaigns.ts` |
| `spirit_layer.style_changed` | The campaign | `spirit.ts` |
| `spirit_layer.toggled` | The campaign | `spirit.ts` |
| `spirit_layer.token.toggled` | Members the handler picks | `spirit.ts` |
| `stealth.ended` | Members the handler picks | `stealth.ts` |
| `stealth.hiding` | Members the handler picks; the sender | `economy.ts` |
| `stealth.kept` | Members the handler picks; the sender | `economy.ts` |
| `token.creature.state` | Members the handler picks | `creatureCombat.ts` |
| `token.damaged` | Members the handler picks | `damage.ts` |
| `token.move.refused` | The sender | `tokens.ts` |
| `token.move.start` | Members the handler picks | `tokens.ts` |
| `token.moved` | Map readers sent the token; members the handler picks | `tokens.ts` |
| `token:appeared` | Members the handler picks | `tokens.ts` |
| `token:disappeared` | Members the handler picks | `tokens.ts` |
| `trap.noticed` | Members the handler picks | `trapDetection.ts` |
| `travel.pace` | Members the handler picks; one socket | `travelPace.ts` |
| `trigger.fired` | Members the handler picks; the sender | `areas.ts` |
| `trigger.resolved` | Members the handler picks | `areaTriggers.ts` |
| `undead.turn.card` | Members the handler picks; the sender | `economy.ts` |
| `undead.turn.closed` | Members the handler picks | `turnUndead.ts` |
| `undead.turned` | Members the handler picks | `turnUndead.ts` |
| `undo.step` | One socket | `tableUndo.ts` |
| `user.joined` | The campaign but the sender | `events.ts` |
| `user.left` | The campaign but the sender | `events.ts` |
| `vibe.settings.updated` | Members the handler picks | `vibeSave.ts` |
| `vibe.updated` | The campaign | `vibeSave.ts` |
| `wall.struck` | Members the handler picks | `structures.ts` |
| `wall.struck.over` | Members the handler picks | `structures.ts` |
| `wall:added` | Map readers, as their role sees it | `walls.ts` |
| `wall:removed` | Map readers | `walls.ts` |
| `wall:updated` | Map readers, as their role sees it; the sender | `walls.ts` |
| `walls:replaced` | Map readers, as their role sees it; the sender | `walls.ts` |
| `weather:state` | Members the handler picks | `sceneWeather.ts` |

<!-- END GENERATED EVENTS -->

---


## Troubleshooting

### Connection Issues

**Problem:** An `error` event with "Unauthorized" right after connecting, then a disconnect
**Solution:** Sign in via REST first and send the session cookie with the handshake; the sign-in may also have ended or the account may still have a two-factor step or a password change to finish, or, as an administrator past their 7 days, two-factor authentication to set up

**Problem:** Socket connects but can't authenticate to campaign
**Solution:** Verify user is a member of the campaign

**Problem:** Events not received
**Solution:** Check that you've authenticated to the campaign first, and that `authenticate` was sent after `connected` arrived: one sent earlier can be dropped without an answer

### Performance Issues

**Problem:** Token movement is laggy
**Solution:** The server passes on at most one frame per 16 ms from a connection, and drops frames past 150 a second from a user. Send about 60 a second at most, and check network latency.

**Problem:** Too many reconnection attempts
**Solution:** Check server logs for disconnection reason

### Permission Issues

**Problem:** "You do not have permission" errors
**Solution:** Check user's role in campaign and token's `controlledBy` field

---

## Reference Links

- [Socket.io Client API](https://socket.io/docs/v4/client-api/)
- [OpenAPI Spec](API_DOCUMENTATION.yaml) — Full REST API and WebSocket event comments
- [API Reference](../../docs/API_REFERENCE.md) — Human-readable API reference

---

**For bugs or issues:** Check server logs and browser console for error messages
