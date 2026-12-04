# 00 — Master Project Plan

> **Parent Index:** [README.md](../README.md)

## 1. Project Vision & Scope

Build a fast-loading, browser-native **Minimalist `.io` Top-Down Battle Royale** designed to run **100% on the frontend** (static hosting with zero dedicated backend).

### In Scope (v1.0)
- **Solo Match Mode:** 25 total contenders per match, instant elimination at `0 HP`, spectator camera upon elimination.
- **Offline Solo & Serverless P2P:** Immediate offline play against 24 AI bots, plus room-code multiplayer via **Trystero** (WebRTC DataChannels).
- **Complete BR Loop:** Seeded procedural map with POIs, flight-path parachute drop, breakable loot crates, explosive barrels, stealth bushes, 5-phase shrinking storm, 6-slot loadout, and end-of-match placement summary.
- **Zero-Asset Presentation:** Procedural Canvas 2D vector graphics + Web Audio API synthesized sound effects + `localStorage` player profile.

### Out of Scope (Deferred to v2.0+)
- Duos / Squads (downed/revive states, team pings).
- Dedicated authoritative Node.js/Colyseus server and competitive anti-cheat ranked leaderboards.
- User accounts, OAuth login, or cloud-synced cosmetics.

---

## 2. Recommended Tech Stack

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Language & Build** | TypeScript + Vite | Strict shared types across `sim/`, `net/`, and `render/`; instant dev HMR and tiny static bundle |
| **2D Rendering** | Native HTML5 Canvas 2D | Zero engine overhead (~0 KB runtime), razor-sharp vector geometry, effortless resize/DPI scaling |
| **P2P Multiplayer** | Trystero (WebRTC) | Serverless room signaling over public MQTT/Nostr relays; reliable + unreliable DataChannel messaging |
| **Audio** | Native Web Audio API | Procedural gunshots, hitmarkers, crate breaks, and explosions without loading audio files |
| **Unit Testing** | Vitest | Fast headless testing of pure `src/sim/` physics, storm math, ballistics, and bot FSM |

---

## 3. Planned Source Directory Blueprint

When implementation begins, the repository will follow a strict **Simulation / Transport / Presentation** separation:

```text
c:\Projects\Games\Battle Royale\
├── README.md
├── docs/                           # This design documentation suite
├── index.html                      # Entry shell & HUD/Lobby overlay containers
├── package.json
├── tsconfig.json
└── src/
    ├── main.ts                     # App bootstrap, screen state router (Lobby -> Match -> Summary)
    ├── sim/                        # PURE TYPESCRIPT ONLY (No window, document, Canvas, or WebRTC)
    │   ├── constants.ts            # Canonical world, weapon, storm, loot, and player constants
    │   ├── types.ts                # Entity, input, snapshot, and event interfaces
    │   ├── rng.ts                  # Seeded Mulberry32 PRNG
    │   ├── spatialGrid.ts          # 160x160 spatial hash for collision, AI & AOI
    │   ├── mapGen.ts               # Seeded POIs, walls, bushes, crates, barrels, flight path
    │   ├── storm.ts                # 5-phase zone timers, center drift & outside-zone damage
    │   ├── movement.ts             # Kinematics, tactical dash, circle/AABB collision resolution
    │   ├── combat.ts               # Weapons, projectiles, spread, reload, grenades, armor split
    │   ├── loot.ts                 # Crate/barrel destruction, weighted drops, inventory & swaps
    │   ├── bots.ts                 # 6-state AI FSM, ray-whisker steering, combat & healing logic
    │   └── engine.ts               # Fixed 20 Hz simulation step() & match lifecycle state machine
    ├── net/                        # Transport abstraction (Offline Local vs Trystero Host/Client)
    │   ├── transport.ts            # Transport interface (sendInput, onSnapshot, onEvent)
    │   ├── localTransport.ts       # Zero-latency Solo mode loop wrapper
    │   ├── trysteroTransport.ts    # WebRTC Host-Peer room manager & compact snapshot codec
    │   └── predictor.ts            # Client-side prediction, reconciliation & entity interpolation
    ├── render/                     # HTML5 Canvas 2D rendering pipeline
    │   ├── palette.ts              # Minimalist .io colors, rarity outlines & theme tokens
    │   ├── camera.ts               # Smooth follow, spectator tracking & trauma screen shake
    │   ├── worldRenderer.ts        # Grid floor, POIs, walls, bushes (alpha reveal), storm overlay
    │   ├── entityRenderer.ts       # Circular players, weapon barrels, bullets, crates, pickups
    │   └── minimapRenderer.ts      # Offscreen cached terrain + live zone/player dot overlay
    ├── audio/                      # Procedural Web Audio synthesizer
    │   └── synthAudio.ts           # Distance-attenuated weapon, impact, crate & explosion SFX
    └── ui/                         # Lightweight DOM HUD & Lobby overlays
        ├── lobby.ts                # Solo / Host / Join Room UI, nickname & color picker
        ├── hud.ts                  # Alive counter, kill feed, storm timer, hotbar, reload arc
        └── storage.ts              # Versioned localStorage profile & lifetime stats
```

---

## 4. Phased Implementation Roadmap

### Phase 1 — Pure Simulation & Solo Sandbox
- **Goal:** Playable local arena with 1 player, walls, basic shooting, and smooth camera.
- **Deliverables:** `src/sim/constants.ts`, `rng.ts`, `spatialGrid.ts`, `movement.ts`, `combat.ts`, `engine.ts` + Canvas renderer (`camera.ts`, `worldRenderer.ts`, `entityRenderer.ts`).
- **Exit Criteria:** Player moves (`WASD`), dashes (`Space`/`Shift`), aims with mouse, shoots visible projectiles, collides cleanly with walls, and reloads manually (`R`) at 60 FPS render / 20 Hz sim.

### Phase 2 — Complete Battle Royale Loop
- **Goal:** Full start-to-finish Solo match loop on the procedural map.
- **Deliverables:** `mapGen.ts` (5 POIs + flight path), `storm.ts` (5 phases), `loot.ts` (crates, explosive barrels, 6-slot inventory, death drops), HUD (`hud.ts`, `minimapRenderer.ts`), and Spectator / Victory screens.
- **Exit Criteria:** Player drops from the flight plane, breaks crates, swaps weapons, takes/heals damage, navigates shrinking circles, and sees accurate placement `#1–#25` on end screen.

### Phase 3 — AI Bot Backfill & Stealth Dynamics
- **Goal:** Lively 25-contender matches in Solo mode.
- **Deliverables:** `bots.ts` (6-state FSM + steering + humanized aim) and stealth bush occlusion logic.
- **Exit Criteria:** Bots parachute at staggered intervals, break crates for gear, fight each other, use meds, stay inside the shrinking storm, and produce realistic 3–5 minute matches.

### Phase 4 — Serverless WebRTC P2P Multiplayer
- **Goal:** Friends join a shared 25-contender match via room link/code with zero backend.
- **Deliverables:** `trysteroTransport.ts`, `predictor.ts`, Host/Join lobby flow (`lobby.ts`), AOI snapshot filtering, and graceful disconnect handling.
- **Exit Criteria:** 2–8+ browser tabs connect via Trystero room ID, host runs 20 Hz sim + bot backfill, remote peers experience smooth interpolated movement and responsive predicted controls.

### Phase 5 — Procedural Audio, Juice & Deployment
- **Goal:** Tactile game feel and live static web deployment.
- **Deliverables:** `synthAudio.ts`, directional hit/damage indicators, trauma screen shake, `storage.ts` (`localStorage` stats), and static production build (`vite build`) deployed to GitHub Pages / Cloudflare Pages.
- **Exit Criteria:** Automated Vitest simulation suite passes; zero console errors; static bundle loads in under 2 seconds.

---

## 5. Technical Risk Register

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Strict NAT / Corporate Firewalls block WebRTC P2P** | Peers fail to connect in ~10–15% of restricted networks | Surface clear connection status/retry in Lobby; keep Solo vs. Bots always functional; optional public STUN list (`stun.l.google.com`) + optional user-provided TURN URL config |
| **Host Player Closes Tab Mid-Match** | Active P2P match terminates for connected peers | Detect host heartbeat timeout (`>3.0 s`), display clear "Host Disconnected" summary with final placement snapshot, and offer 1-click "Start New Solo / Host Match" |
| **Public Signaling Relay Throttling (Trystero)** | Room discovery takes >5s or drops under heavy traffic | Use Trystero strategies with redundant relay URLs (e.g., Nostr + MQTT fallback) and exchange all gameplay traffic directly over WebRTC DataChannels post-handshake |
| **Bandwidth Saturation with 25 Entities + Bullets** | Lag spikes for peers on slow connections | Use compact numeric/typed arrays, send deltas/AOI-filtered entities within viewport radius (`~1400` units), and cap snapshot rate at `20 Hz` |
| **Browser Tab Throttling on Host** | `setInterval` slows to 1 Hz if host switches tabs | Pause/warn host or switch to Web Worker timer for the 20 Hz simulation loop so background throttling does not freeze peer physics |

---

## 6. Cross-Document Alignment Checklist

Every mechanic specification in `docs/` shares the same canonical numbers defined in [README.md](../README.md):
- **Next:** Read [01 — Architecture & Netcode](01-architecture-and-netcode.md) for the simulation loop and Trystero P2P protocol.
