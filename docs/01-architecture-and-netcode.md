# 01 — Architecture & Netcode

> **Parent Index:** [README.md](../README.md) | **Master Plan:** [00-master-project-plan.md](00-master-project-plan.md)

## 1. Architectural Separation (`sim` / `net` / `render`)

To support **Offline Solo**, **Frontend-Only WebRTC P2P**, and a potential future dedicated server without rewriting gameplay logic, the codebase enforces strict unidirectional boundaries:

```mermaid
flowchart TB
    UI["src/ui & src/render & src/audio (Browser DOM / Canvas / WebAudio)"]
    NET["src/net (LocalTransport OR TrysteroTransport + Predictor)"]
    SIM["src/sim (Pure TypeScript Simulation — Zero Browser APIs)"]

    UI -->|"PlayerInput (WASD, aim, fire, dash, slot)"| NET
    NET -->|"Authoritative / Predicted WorldState + Events"| UI
    NET <-->|"step(inputs, dt=50ms)"| SIM
```

### Boundary Rules
- **`src/sim/`:** Pure TypeScript only. **Forbidden imports:** `window`, `document`, `HTMLCanvasElement`, `AudioContext`, `trystero`, `localStorage`. All randomness uses the seeded `Mulberry32` PRNG passed into simulation state.
- **`src/net/`:** Implements a single `GameTransport` interface so the UI and Renderer never care whether they are talking to a local loop or a remote WebRTC Host.
- **`src/render/` & `src/audio/`:** Purely reactive consumers of interpolated snapshots and discrete combat events (`ShotFired`, `EntityHit`, `CrateBroken`, `Explosion`).

---

## 2. Fixed-Timestep Simulation & Match Lifecycle

### Tick & Render Cadence
- **Simulation Tick Rate:** `20 Hz` (`FIXED_DT = 0.05` seconds per tick).
- **Render Rate:** Uncapped `requestAnimationFrame` (`60–144 Hz`), interpolating between `prevSnapshot` and `currSnapshot`.
- **Host Timer Strategy:** Run the Host's `20 Hz` tick loop inside a lightweight **Web Worker** (or drift-corrected accumulator) so background browser tab throttling does not stall connected P2P peers.

### Match State Machine

```mermaid
stateDiagram-v2
    [*] --> LOBBY: App Open / Host Room
    LOBBY --> FLIGHT_DROP: Host clicks Start (generates seed + 25 contenders)
    FLIGHT_DROP --> ACTIVE: All players jumped or flight ends (12s)
    ACTIVE --> MATCH_OVER: aliveCount <= 1
    MATCH_OVER --> LOBBY: Play Again / Return to Lobby
```

| State | Duration | Behavior |
| :--- | :--- | :--- |
| `LOBBY` | Unlimited | Human peers join Trystero room; ready flags & chosen colors/names collected; AI backfill previewed (`25 - humans`) |
| `FLIGHT_DROP` | `12.0 s` | Map seed & plane line broadcast; humans/bots choose jump timing (`Space`); storm Phase 1 target previewed on minimap |
| `ACTIVE` | `3–5 min` | Full combat, looting, bot FSM, and 5-phase storm shrinking until `aliveCount <= 1` |
| `MATCH_OVER` | Until dismiss | Winner banner (`#1 Victory`) or Host-disconnect fallback; lifetime stats flushed to `localStorage` |

---

## 3. Serverless WebRTC P2P Topology (Trystero)

### Why Trystero?
Trystero establishes direct **WebRTC DataChannels** between browsers using public serverless relays (Nostr / MQTT / BitTorrent trackers) solely for the initial SDP/ICE handshake. Once connected, **all match inputs and snapshots travel peer-to-peer** with zero server hosting cost.

### Host-Peer Authority Model
1. **Room Creation:** Host creates/shares a room code (e.g., `?room=BR-7K2M`).
2. **Authority:** The Host browser instantiates the single authoritative `SimulationEngine` (running all `25` contenders: Host + remote humans + AI bots).
3. **Peer Input Upstream:** Remote peers sample local keyboard/mouse at `60 Hz` (or `20 Hz` coalesced) and send compact `InputPacket` messages to the Host over an **unreliable/unordered** DataChannel (`maxRetransmits: 0`) for minimal head-of-line blocking.
4. **Host Snapshot Downstream:** Every `50 ms` (`20 Hz`), the Host computes an **Area-of-Interest (AOI)** filtered `WorldSnapshot` per connected peer and sends it over an unreliable DataChannel.
5. **Reliable Event Channel:** Discrete critical events (`MatchStart` with map seed, `PlayerEliminated`, `LootSpawned`/`LootPicked`, `MatchOver`) use a **reliable** Trystero action so kill-feed entries and crate breaks never silently vanish.

---

## 4. Network Packet Contracts

### Client -> Host: `InputPacket` (Unreliable, ~24 bytes binary)
| Field | Type | Notes |
| :--- | :--- | :--- |
| `seq` | `uint32` | Monotonic input sequence number for client reconciliation |
| `tick` | `uint32` | Client's estimated server tick |
| `moveX`, `moveY` | `int8` | Quantized movement axes (`-1, 0, 1`) |
| `aimAngle` | `uint16` | Radians quantized to `0..65535` (`angle / 2π * 65535`) |
| `buttons` | `uint8` bitmask | Bit 0: `Fire`, Bit 1: `Dash`, Bit 2: `Reload`, Bit 3: `Interact`, Bit 4: `Jump/Drop` |
| `activeSlot` | `uint8` | Selected hotbar slot (`0..5`) |

### Host -> Client: `WorldSnapshot` (Unreliable, AOI-Culled)
- **AOI Radius:** `1500` units around the peer's current camera target (living player or spectated player). Entities outside `1500` units are omitted from dynamic entity arrays (while storm state and alive count remain global).
- **Contents:**
  - `serverTick` (`uint32`), `lastProcessedInputSeq` (`uint32` for that specific peer)
  - `storm`: `{ phase, phaseTimer, currX, currY, currR, nextX, nextY, nextR }`
  - `players[]` (within AOI): `{ id, x, y, vx, vy, aim, hp, armor, stateFlags, activeWeaponId, ammoInMag, dashCooldown }`
  - `projectiles[]` (within AOI): `{ id, x, y, vx, vy, type }`
  - `lootDrops[]` (within AOI): `{ id, x, y, itemType, amount }`

---

## 5. Client-Side Prediction, Reconciliation & Interpolation

### Local Player (Zero Input Lag)
1. **Predict Immediately:** On every frame, the client stores `{ seq, input }` in an `unackedInputs[]` ring buffer and runs `predictPlayerStep()` locally on its own player avatar.
2. **Reconcile on Snapshot:** When `WorldSnapshot` arrives with `lastProcessedInputSeq`:
   - Set local player position/velocity/dash state to the Host's authoritative values.
   - Discard inputs with `seq <= lastProcessedInputSeq`.
   - Re-apply all remaining `unackedInputs[]` on top of the authoritative state.
   - If position error `< 2` units, ignore; if `2..40` units, smoothly blend over 3 frames; if `> 40` units (e.g., knockback/teleport), snap cleanly.

### Remote Players & Projectiles (Smooth Motion)
- **Interpolation Delay:** Render remote players and projectiles at `renderTime = estimatedHostTime - 80 ms` (`~1.6` ticks behind the newest snapshot).
- **Extrapolation Cap:** If a snapshot arrives late, extrapolate linearly for at most `100 ms`, then freeze until the next packet arrives to avoid rubber-banding through walls.

### Host Disconnect & Edge Cases
- **Heartbeat:** Host emits a `serverTick` every `50 ms` (or `250 ms` idle ping). If a peer receives nothing for `3.0 seconds`:
  - Show a clean overlay: *"Host connection lost — Match ended at #N remaining"*.
  - Do not attempt fragile mid-match host migration in v1; let players click **Host New Match** or **Play Solo**.
