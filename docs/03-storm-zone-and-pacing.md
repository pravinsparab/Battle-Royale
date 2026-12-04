# 03 — Storm Zone & Pacing

> **Parent Index:** [README.md](../README.md) | **Prev:** [02-map-pois-and-drop-phase.md](02-map-pois-and-drop-phase.md)

## 1. Pacing Goal

To hit the **3–5 minute target match duration** for 25 contenders on a `3200 × 3200` map, the storm circle uses **5 escalating phases** that prevent passive edge-camping while giving players time for early looting and mid-game rotations.

---

## 2. Five-Phase Storm Schedule

- **Initial Circle:** Centered at `(1600, 1600)` with radius `R₀ = 2265` units (just circumscribing the entire `3200 × 3200` square: $\sqrt{1600^2 + 1600^2} \approx 2262.7$).

| Phase | Wait (Preview) | Shrink Duration | End Radius (`R`) | Outside-Zone DPS | Total Elapsed |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Phase 1** | `25 s` | `30 s` | `1100` u | `3 HP/sec` | `0:55` |
| **Phase 2** | `20 s` | `25 s` | `650` u | `6 HP/sec` | `1:40` |
| **Phase 3** | `15 s` | `20 s` | `320` u | `11 HP/sec` | `2:15` |
| **Phase 4** | `12 s` | `18 s` | `110` u | `18 HP/sec` | `2:45` |
| **Phase 5 (Final)** | `10 s` | `20 s` | `0` u | `28 HP/sec` | `3:15` |

* **Post-Phase 5:** Once `R = 0`, the zone remains closed at `28 HP/sec` until a single survivor remains (guaranteed hard match cap around `~3:30–4:00`).

---

## 3. Next-Zone Center-Drift Algorithm

When a phase begins its **Wait** window, the simulation immediately computes and broadcasts `nextZone = { x, y, r }` so players and AI bots can plan rotations on the minimap.

### Formula
1. Let current safe zone be `(currX, currY, currR)` and target radius be `nextR`.
2. Maximum allowed center shift so the new circle stays **completely inside** the old circle:
   $$\text{maxOffset} = \max(0,\ currR - nextR - 40)$$
   *(The `40`-unit safety margin prevents tangent edge pinch points near map borders.)*
3. Pick random angle $\alpha \in [0, 2\pi)$ and biased distance $d = \sqrt{u} \cdot \text{maxOffset}$ (with $u \in [0, 1]$ from seeded PRNG).
4. Clamp `(nextX, nextY)` within `[nextR + 80, 3200 - nextR - 80]` for Phases 1–3 so final fights stay inside playable terrain rather than pinned against the map boundary wall.

### Linear Interpolation During Shrink
During the `Shrink` window with progress $t \in [0, 1]$:
- `activeX = lerp(startX, nextX, t)`
- `activeY = lerp(startY, nextY, t)`
- `activeR = lerp(startR, nextR, t)`

---

## 4. Outside-Zone Damage & Visual Feedback

### Damage Rules
- Evaluated once per tick (`dt = 0.05 s`) for every living, non-parachuting contender whose distance from `(activeX, activeY)` exceeds `activeR`:
  $$\text{dist} = \sqrt{(p_x - \text{activeX})^2 + (p_y - \text{activeY})^2} > \text{activeR}$$
- **Armor Bypass:** Storm damage **ignores Armor/Shields** and deducts directly from `HP` (`damage = phaseDPS * dt`), rewarding players who carry Bandages/Medkits for late-zone rotations.
- **Kill Attribution:** If a player dies to the storm within `6.0 seconds` of taking damage from an attacker, credit the elimination to that attacker; otherwise attribute to `"The Storm"`.

### Visual & Audio Cues
- **Canvas World Overlay:** Entire map outside the safe circle is tinted with translucent crimson (`rgba(220, 38, 38, 0.24)`) plus a crisp `3 px` pulsing red perimeter ring (`#ef4444`).
- **Minimap Preview:** White solid ring = current active storm edge; dashed white/amber ring = next target safe zone; if player is outside the next zone, draw a thin dashed guide line from player dot toward `nextZone` center.
- **Screen Vignette & Hum:** Subtle red radial edge pulse + low-pass filtered procedural wind/static hum when standing outside the safe zone.
