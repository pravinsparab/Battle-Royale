# Minimalist `.io` Battle Royale — Project Plan & Design Docs

A 100% **frontend-only**, 2D top-down Minimalist `.io` Battle Royale web game supporting **Offline Solo (vs. 24 AI bots)** and **Serverless WebRTC Peer-to-Peer Multiplayer** via Trystero.

> **Status:** Implemented and playable. The graphics & player overhaul (G0–G4, [doc 09](docs/09-graphics-and-player-overhaul-plan.md)) is implemented on branch `feat/graphics-overhaul`.

---

## Core Design Pillars

1. **Instant Browser Experience:** Pure 2D vector Canvas rendering and procedural Web Audio API sound effects—zero heavy 3D assets, sprite sheets, or external `.mp3` downloads.
2. **Zero-Server Multiplayer:** Plays completely offline in Solo mode, or hosts 25-contender matches (friends + AI bot backfill) over WebRTC DataChannels using Trystero public signaling relays.
3. **Simulation-First Architecture:** `src/sim/` contains zero DOM or browser APIs so the exact same simulation runs locally, inside a P2P host browser, or on a future dedicated server.
4. **Crisp 3–5 Minute Pacing:** Compact `3200 × 3200` seeded POI map, flight-path parachute drop, 5-phase storm circle, fast visible projectiles, tactical dash, and destructible crates/barrels.

---

## Documentation Map

| Doc | Topic | Summary |
| :--- | :--- | :--- |
| [00 — Master Project Plan](docs/00-master-project-plan.md) | Roadmap & Structure | Phased milestones (1–5), planned directory layout, tech stack, and risk register |
| [01 — Architecture & Netcode](docs/01-architecture-and-netcode.md) | Engine & WebRTC P2P | `sim`/`net`/`render` decoupling, 20 Hz tick loop, Trystero protocol, prediction & interpolation |
| [02 — Map, POIs & Drop Phase](docs/02-map-pois-and-drop-phase.md) | World & Entry | Seeded `3200 × 3200` generation, 5 named POIs, `160 × 160` spatial grid, flight-path parachute drop |
| [03 — Storm Zone & Pacing](docs/03-storm-zone-and-pacing.md) | Shrinking Circle | 5-phase storm timing, center-drift algorithm, HP-only tick damage, and minimap preview |
| [04 — Movement, Dash & Collision](docs/04-movement-dash-and-collision.md) | Player Kinematics | 8-way WASD + aim, tactical dash, circle/AABB sliding collisions, and stealth bush occlusion |
| [05 — Weapons, Ballistics & Combat](docs/05-weapons-ballistics-and-combat.md) | Gunplay & Damage | Complete weapon matrix, projectile tracers, spread/reload rules, armor split, and spectator mode |
| [06 — Loot, Inventory & Destructibles](docs/06-loot-inventory-and-destructibles.md) | Items & Props | 6-slot loadout + armor, smart auto-pickup, breakable crates, explosive barrels, death drops |
| [07 — AI Bots & Lobby Backfill](docs/07-ai-bots-and-lobby-backfill.md) | Bot Intelligence | 25-contender backfill, 6-state FSM, obstacle steering, strafing combat, humanized aim |
| [08 — Visual Style, HUD & Audio](docs/08-visual-style-hud-and-audio.md) | Presentation & UX | Minimalist `.io` color system, Canvas layers, HUD layout, procedural Web Audio SFX, `localStorage` |
| [09 — Graphics & Player Overhaul Plan](docs/09-graphics-and-player-overhaul-plan.md) | Visual Upgrade | Render perf foundation, animated player/weapons, combat juice, world atmosphere, camera & HUD polish |
| [10 — Feature Roadmap](docs/10-feature-roadmap.md) | New Functionality | Gameplay depth, modes, progression, social/P2P, UX/platform, content & tech — sliced into v1.1–v2.0 |

---

## Canonical Match Constants (Quick Reference)

| Parameter | Value | Reference |
| :--- | :--- | :--- |
| **Contenders per Match** | `25` (humans + AI bot backfill) | [07-ai-bots-and-lobby-backfill.md](docs/07-ai-bots-and-lobby-backfill.md) |
| **Simulation Tick Rate** | `20 Hz` (`50 ms` fixed step) | [01-architecture-and-netcode.md](docs/01-architecture-and-netcode.md) |
| **Map Dimensions** | `3200 × 3200` units (`20 × 20` spatial grid) | [02-map-pois-and-drop-phase.md](docs/02-map-pois-and-drop-phase.md) |
| **Target Match Length** | `3–5 minutes` (5 storm phases) | [03-storm-zone-and-pacing.md](docs/03-storm-zone-and-pacing.md) |
| **Player Radius / Base Speed** | `18` units / `220 units/sec` | [04-movement-dash-and-collision.md](docs/04-movement-dash-and-collision.md) |
| **Health / Max Armor** | `100 HP` / `100 Armor` (`50%` absorption) | [05-weapons-ballistics-and-combat.md](docs/05-weapons-ballistics-and-combat.md) |
