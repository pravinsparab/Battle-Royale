# 02 — Map, POIs & Drop Phase

> **Parent Index:** [README.md](../README.md) | **Prev:** [01-architecture-and-netcode.md](01-architecture-and-netcode.md)

## 1. World Dimensions & Seeded Generation

- **Map Size:** `3200 × 3200` world units (`x ∈ [0, 3200]`, `y ∈ [0, 3200]`).
  - At base movement speed (`220 u/s`), crossing edge-to-edge takes `~14.5 seconds`, keeping matches compact and action-dense for 25 contenders.
- **Deterministic Seed (`seed: uint32`):**
  - Generated once by the Host (or Solo client) at match start and sent in `MatchStart`.
  - Both Host and all Peers run `generateMap(seed)` using `Mulberry32` PRNG so static walls, buildings, rocks, and stealth bushes match identically with **zero map-geometry network bandwidth**.

---

## 2. Spatial Partitioning Grid

To keep `20 Hz` physics, AI sight checks, and P2P Area-of-Interest (AOI) filtering fast:
- **Grid Resolution:** `20 × 20` uniform cells (`CELL_SIZE = 160` units).
- **Static Layer:** Walls, building corners, rocks, and stealth bushes are indexed once at match generation.
- **Dynamic Layer:** Cleared and re-inserted at the start of every `20 Hz` tick for players, destructible crates, explosive barrels, projectiles, and ground loot.
- **Benefit:** Collision checks only test objects in the entity's overlapping `1–4` cells instead of iterating all `100+` world objects.

---

## 3. Named Points of Interest (POIs) & Biomes

The procedural generator places **5 core POIs** using jittered quadrant/center anchors (guaranteeing minimum separation so POIs never overlap), then fills open lanes with scattered rocks, trees/bushes, and roadside crate clusters:

| POI | Map Anchor | Layout Style | Cover & Loot Profile |
| :--- | :--- | :--- | :--- |
| **Central Citadel** | Center (`~1600, 1600`) ± 180u | 4-building stone/concrete courtyard with open central plaza & 4 entry choke points | **High Risk / High Loot:** 8–10 crates, 3–4 explosive barrels, high AR/Sniper/Heavy Armor weight |
| **Cargo Yard** | Quadrant (jittered) | Parallel rectangular shipping-container lanes creating tight peek corridors | **Close-Quarters:** 6–8 crates, 4 explosive barrels, strong Shotgun/SMG spawn bias |
| **Twin Bunkers** | Quadrant (jittered) | Two thick-walled bunkers facing each other with sandbag/rock trenches between | **Tactical Peek:** 5–7 crates, guaranteed Medkit/Armor spawns inside bunker rooms |
| **Pine Outpost** | Quadrant (jittered) | Small wooden lodge surrounded by dense stealth bush clusters and boulder rings | **Stealth Ambush:** 4–6 crates, 10–14 stealth bushes for flank plays |
| **Fuel Depot** | Quadrant (jittered) | Open forecourt with pillars, wrecked barrier walls, and high barrel density | **Volatile Chaos:** 5–6 crates, 6–8 explosive barrels, high Grenade/SMG weight |

### Generation Rules & Pathability Guarantees
- **Minimum Corridor Clearance:** Every obstacle placement validates at least `52` units (`> 2.8×` player radius) of clearance around building doorways and between solid walls so players and AI bots never get wedged.
- **Border Margin:** No crates or buildings spawn within `120` units of the outer `0 / 3200` map boundary.

---

## 4. Flight-Path Parachute Drop Mechanic

Every match begins with a **12-second Flight Drop Phase** (`FLIGHT_DROP`) to distribute the 25 contenders naturally across POIs without unfair spawn-camping.

```mermaid
sequenceDiagram
    participant Plane as Drop Plane (Chord across Map)
    participant Player as Player / Bot
    participant Map as Ground Level (z = 0)

    Note over Plane: Random perimeter entry -> opposite exit chord (12.0s)
    Plane->>Player: Carried along flight line (Minimap visible)
    Player->>Player: Press [Space] / Click Drop (or auto-eject at 11.5s)
    Note over Player: Descent Phase (1.6s): steer drift ±140 u/s, scale 1.8x -> 1.0x
    Player->>Map: Land at Ground Level (0.5s landing grace / weapons ready)
```

### Exact Drop Parameters
1. **Flight Path Calculation:**
   - Pick a random entry angle `θ ∈ [0, 2π)` on a circle of radius `1450` centered at `(1600, 1600)`, and exit at `θ + π + offset` (`offset ∈ [-0.35, 0.35]` rad) so the plane always crosses near the map interior.
2. **Ejection Window:**
   - Plane traverses entry → exit in `12.0 seconds`.
   - Players may press `Space` / Click **Drop** anytime after `0.8 s` to jump.
   - Any player still onboard at `11.5 s` is automatically ejected.
3. **Parachute Descent (`1.6 seconds`):**
   - While descending (`isParachuting = true`), the contender renders at scale `1.8× → 1.0×` with a simple circular parachute ring + ground drop shadow.
   - Player can steer horizontally at `140 u/s` (`WASD`) to fine-tune landing onto a crate or doorway.
   - Parachuting players **cannot shoot or be shot** until touchdown.
4. **Touchdown:**
   - Upon landing (`altitude = 0`), player gains immediate movement/looting control with Fists equipped (`Slot 3`).
