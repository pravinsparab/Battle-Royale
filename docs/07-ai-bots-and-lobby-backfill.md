# 07 — AI Bots & Lobby Backfill

> **Parent Index:** [README.md](../README.md) | **Prev:** [06-loot-inventory-and-destructibles.md](06-loot-inventory-and-destructibles.md)

## 1. Lobby Backfill Rules (`25` Contenders)

To guarantee instant Solo play and lively P2P rooms even with just 2–4 friends:
- `botCount = max(0, 25 - connectedHumanCount)`.
- Each bot receives a deterministic seeded name (e.g., `ApexDot`, `Vector9`, `Kite`, `Hex`, `Vortex`), distinct minimalist circle color, and a randomized skill tier (`50%` Casual, `35%` Standard, `15%` Sharp) so end-game duels stay exciting without feeling robotic.
- Bots are simulated **inside `src/sim/bots.ts` on the Host** using the exact same `PlayerInput` structure as human players—meaning bots obey identical movement speeds, reload timers, dash cooldowns, and collision rules.

---

## 2. Bot Finite State Machine (FSM)

```mermaid
stateDiagram-v2
    [*] --> PARACHUTE: Match Starts
    PARACHUTE --> LOOT: Touches Ground
    LOOT --> ROTATE_TO_ZONE: Outside Safe Zone or Late Phase
    LOOT --> COMBAT: Enemy Spotted in Sight & Has Gun
    ROTATE_TO_ZONE --> COMBAT: Threat Within 360u
    COMBAT --> HEAL: HP < 45 & Has Meds & Out of Direct LOS
    COMBAT --> LOOT: Enemy Eliminated / Lost Sight
    HEAL --> COMBAT: Enemy Pushes Within 220u
    HEAL --> ROTATE_TO_ZONE: Heal Complete
```

### State Priorities (Evaluated Every `2` Sim Ticks / `100 ms`)
1. **Storm Survival Override (`ROTATE_TO_ZONE`):**
   - If outside `activeZone` or within `90 u` of an actively shrinking border, prioritize moving toward `nextZone` center + lateral jitter (while still taking opportunistic shots if blocked).
2. **Emergency Healing (`HEAL`):**
   - If `hp < 45`, owns Bandage/Medkit, and no visible enemy within `260 u` (or broke line-of-sight behind a wall), trigger `Slot 5/6` heal.
3. **Combat Engagement (`COMBAT`):**
   - Selects best gun for distance (Shotgun/SMG `< 260 u`, AR/Pistol `260–550 u`, Sniper `> 500 u`).
   - **Strafing & Dash:** Orbits target at optimal weapon range, switches strafe direction every `0.9–1.6 s`, and triggers **Dash** defensively when HP drops rapidly or a Grenade lands nearby (`< 150 u`).
4. **Looting & Crate Breaking (`LOOT`):**
   - Scans spatial grid (`radius = 480 u`) for higher-tier weapons, armor, meds, or unopened wooden crates.
   - If unarmed (`Fists` only), sprints to nearest crate and punches/breaks it before seeking fights.

---

## 3. Navigation & Obstacle Steering

Bots do not require heavy navmesh baking on a dynamic destructible map:
- **5-Whisker Ray Steering:** Cast 5 short forward feeler rays (`0°`, `±28°`, `±58°` at length `75 u`) against static walls/rocks/barrels.
- If center whisker hits an obstacle, steer toward the clearest side whisker; if stuck (`moved < 8 u` over `0.6 s`), trigger a brief perpendicular unstuck turn + optional dash.
- **Stealth Bush Awareness:** Bots cannot "see" a player hidden inside an untouched stealth bush unless the bot walks within `110 u` OR the player fires within `650 u` (preventing unfair AI wall-hack behavior).

---

## 4. Humanized Aim & Reaction Curves

To make bots feel like real browser players rather than aimbots:
- **Reaction Delay:** `180–350 ms` lag before snapping aim onto a newly spotted enemy.
- **Angular Tracking Speed:** Smoothly turns `aimAngle` toward target lead position (with imperfect velocity prediction).
- **Skill-Based Aim Jitter:**

| Bot Tier | Reaction Delay | Angular Error (`±deg`) | Uses Dash? | Uses Grenades? |
| :--- | :--- | :--- | :--- | :--- |
| **Casual (50%)** | `340 ms` | `±9.5°` | Rarely (`20%`) | No |
| **Standard (35%)** | `240 ms` | `±5.0°` | Situational (`60%`) | Yes (on cover) |
| **Sharp (15%)** | `170 ms` | `±2.2°` | Actively (`90%`) | Yes (predictive) |
