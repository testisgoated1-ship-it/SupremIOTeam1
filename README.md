# SUPREM TEAMS

A faithful recreation of **suprem.io** — an online battle arena platformer — extended with **full team modes** (2v2, 3v3, 4v4).

Built with:
- **Node.js** + **Express** — HTTP server
- **WebSockets** (ws library) — real-time multiplayer
- **Canvas2D** — game renderer (no game engine dependency)
- **Vanilla JS** — client-side game loop & input

---

## Quick Start

```bash
npm install
npm start
# Open http://localhost:3000
```

To play with friends on the same network, share your local IP and port.

---

## Game Modes

| Mode | Description |
|------|-------------|
| Free For All | Everyone vs everyone, last player with lives wins |
| 2v2 Teams | 2 players on Red vs 2 on Blue |
| 3v3 Teams | 3 vs 3 |
| 4v4 Teams | 4 vs 4 |

---

## Controls (same as suprem.io)

| Key | Action |
|-----|--------|
| **W** | Jump / Double Jump |
| **A / D** | Move left / right |
| **SPACE** | Attack |
| **SHIFT** | Use ability |
| **F** | Pick up / drop weapon |
| **S** (ghost) | Move ghost down |
| **TAB** | Scoreboard |

---

## Abilities (same as suprem.io)

| Ability | Effect | Cooldown |
|---------|--------|----------|
| **Impel** | Dash 5 blocks, brief invincibility | 10s |
| **Upsurge** | Launch upward with great force | 9s |
| **Wallbreaker** | Massive fist punch, break blocks | 10s |

---

## Weapons

### Guns
Revolver, Rifle, Shotgun, Semi-Auto Shotgun, SMG, Sniper, Bazooka

### Melee
Katana, Greatsword, Pitchfork, Hammer

### Throwables
Grenade, Shuriken, Molotov

---

## Team Features (new vs suprem.io)

- **Auto-balance** — server assigns players to keep teams equal
- **Manual team pick** — choose Red or Blue before joining
- **Team HUD** — per-player life tracking shown for each team
- **Team kill feed** — color-coded kills showing which team scored
- **Team score** — kill counts tracked per team
- **Win condition** — team wins when all enemies are eliminated

---

## Private Matches

1. Click **PRIVATE MATCH** → **CREATE PRIVATE** to get a room code
2. Share the 6-character code with friends
3. Friends click **PRIVATE MATCH**, enter the code, click **JOIN**
4. Host can configure settings (lives, damage multiplier, weapon set, map) before starting

---

## Architecture

```
supremteams/
├── server.js           # Express + WebSocket server, room routing
├── server/
│   └── GameRoom.js     # Authoritative game simulation (physics, weapons, teams)
└── public/
    ├── index.html      # Game shell
    ├── css/style.css   # Full UI styling
    └── js/
        ├── constants.js  # Shared: weapons, maps, abilities, physics (server + client)
        ├── renderer.js   # Canvas2D drawing routines
        └── game.js       # Client: WebSocket, input, HUD, screens
```

The server runs an **authoritative simulation** at 60Hz. Clients send inputs and receive snapshots. The client renders interpolated state from the latest snapshot.
