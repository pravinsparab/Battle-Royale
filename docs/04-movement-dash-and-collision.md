# 04 — Movement, Dash & Collision

> **Parent Index:** [README.md](../README.md) | **Prev:** [03-storm-zone-and-pacing.md](03-storm-zone-and-pacing.md)

## 1. Player Kinematics & Speed Modifiers

- **Player Collision Shape:** Circle with radius `R = 18` units.
- **Aim Orientation:** Continuous `aimAngle` in radians derived from `(mouseWorldX - playerX, mouseWorldY - playerY)`.
- **Input Normalization:** 8-way `WASD` / Arrow movement vector `(moveX, moveY)` is normalized to unit length (`1 / √2` on diagonals) so diagonal movement never gives a speed exploit.

### Movement Speed Modifiers (`BASE_SPEED = 220 u/s`)
| Player State | Multiplier | Effective Speed |
| :--- | :--- | :--- |
| **Fists / Melee / Pistol / SMG** | `1.00×` | `220 u/s` |
| **Assault Rifle / Shotgun** | `0.94×` | `207 u/s` |
| **Sniper Rifle** | `0.88×` | `194 u/s` |
| **Actively Firing** | `0.85×` | Stacks with equipped weapon |
| **Reloading** | `0.82×` | Stacks with equipped weapon |
| **Using Bandage / Medkit** | `0.45×` | `99 u/s` (must stay cautious while healing) |

---

## 2. Tactical Dash Mechanic

A short, responsive dash gives Minimalist `.io` gunfights outplay potential (dodging sniper shots, crossing alley gaps, breaking line-of-sight).

| Parameter | Value | Rule |
| :--- | :--- | :--- |
| **Trigger** | `Space` or `Shift` (while landed) | Uses current WASD direction; if stationary, dashes along `aimAngle` |
| **Dash Speed** | `620 u/s` | Overrides normal speed & firing/healing slow (cancels active heal!) |
| **Dash Duration** | `0.16 s` (`~3` sim ticks, `~100` units covered) | Leaves 3 fading afterimage rings behind player |
| **Cooldown** | `3.5 s` | Shown as circular recharge pip near cursor/hotbar |
| **Invulnerability Frames** | **None (0 ms)** | Hitboxes remain active—dash dodges via speed/positioning, not magic immunity |

---

## 3. Collision Resolution Rules

Every `20 Hz` tick, movement integrates `pos += vel * dt`, then resolves collisions in deterministic order using the `160 × 160` Spatial Grid:

1. **World Bounds Clamp:**
   - Clamp `x, y ∈ [R, 3200 - R]`.
2. **Circle vs. AABB (Walls, Buildings, Crates):**
   - Find closest point `(cx, cy)` on AABB `[minX, maxX] × [minY, maxY]` to player center `(px, py)`.
   - If `dist < R`, push player out along normal `(px - cx, py - cy)` by `(R - dist)`.
   - **Result:** Players glide smoothly along wall surfaces when moving diagonally instead of sticking on corners.
3. **Circle vs. Circle (Rocks, Barrels, Other Players):**
   - **Solid Rocks / Barrels:** Static infinite mass; push player out completely along separation normal.
   - **Player vs. Player:** Soft equal push (`50% / 50%`) so contenders cannot overlap inside the exact same pixel.

---

## 4. Stealth Bushes & Occlusion Logic

Stealth bushes add tactical tension to Minimalist `.io` maps without complex vision cones:
- **Bush Entity:** Circular foliage cluster (`radius = 48–64` units), **non-colliding** (players and bullets pass freely through).
- **Visibility Rules:**
  - **Outside Viewer:** A bush renders at `100%` opacity, hiding any player centered inside it (`dist(player, bush) < bush.r - 6`) from enemies further than `110` units away.
  - **Local Player / Proximity Reveal:** If the local player enters the bush OR gets within `110` units of an occupied bush, the bush fades smoothly to `35%` opacity, revealing hidden occupants.
  - **Combat Reveal:** Firing any weapon or throwing a grenade immediately reveals the shooter (bush flashes/rustles and reveals occupant for `1.2 seconds` regardless of distance).
