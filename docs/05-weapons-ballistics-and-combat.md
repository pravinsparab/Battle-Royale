# 05 — Weapons, Ballistics & Combat

> **Parent Index:** [README.md](../README.md) | **Prev:** [04-movement-dash-and-collision.md](04-movement-dash-and-collision.md)

## 1. Weapon Balance Matrix

All guns fire **fast visible projectiles** (with colored tracer tails) rather than invisible hitscan rays, making long-range duels readable and dodgeable.

| Weapon | Damage / Pellet | Pellets | Fire Rate (RPM) | Projectile Speed | Max Range | Mag Size | Reload | Base Spread | Move Bloom |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Fists (Melee)** | `24` | `1` (arc) | `150` (`0.40s`) | Melee reach `44` u | `44` u | `∞` | `—` | `60°` arc | `0°` |
| **Pistol** | `16` | `1` | `300` (`0.20s`) | `1050 u/s` | `650` u | `12` | `1.1 s` | `2.0°` | `+2.0°` |
| **SMG** | `11` | `1` | `660` (`0.09s`) | `1000 u/s` | `540` u | `28` | `1.4 s` | `4.5°` | `+3.5°` |
| **Shotgun** | `13` (`×6 = 78`) | `6` | `85` (`0.70s`) | `950 u/s` | `340` u | `5` | `1.9 s` | `14.0°` cone | `+2.0°` |
| **Assault Rifle** | `18` | `1` | `460` (`0.13s`) | `1220 u/s` | `820` u | `24` | `1.7 s` | `2.2°` | `+3.2°` |
| **Sniper Rifle** | `68` | `1` | `48` (`1.25s`) | `1750 u/s` | `1250` u | `4` | `2.3 s` | `0.4°` | `+5.5°` |

### Throwables (`Slot 4`)
| Throwable | Fuse / Effect | Radius | Max Damage | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Frag Grenade** | `1.6 s` fuse after throw; bounces off walls (`0.55` restitution) | `140` u | `85` (linear falloff to `20` at edge) | Destroys crates & triggers barrels inside radius |
| **Smoke Grenade** | `0.8 s` fuse; deploys expanding opaque cloud lasting `7.5 s` | `130` u | `0` | Blocks visual rendering of players/loot inside cloud |

---

## 2. Projectile Simulation & Hit Detection

### Swept Segment Collision (Anti-Tunneling)
At `1750 u/s` and `dt = 0.05 s`, a Sniper bullet moves `87.5` units per tick—larger than a player's `36`-unit diameter. Therefore, **every bullet tick performs a continuous line-segment intersection test** from `prevPos` to `nextPos` against:
1. Solid walls & rocks (bullet stops, emits impact spark event).
2. Destructible crates & explosive barrels (applies damage, stops bullet).
3. Living contenders excluding the shooter (`dist(segment, playerCenter) <= playerRadius + bulletRadius`).

*If multiple targets lie along the segment, resolve the **closest `t ∈ [0, 1]`** first.*

### Reload Rules
- Triggered manually with `R` or automatically on firing an empty mag (`ammoInMag === 0`).
- Switching weapon slots, dashing, or starting a heal **cancels an active reload** cleanly (preserving old mag count).

---

## 3. Health, Armor & Damage Splitting

Every contender spawns with `100 HP` and `0 Armor` (`MAX_ARMOR = 100`).

### Damage Resolution Order
1. **Incoming Ballistic / Explosive / Melee Damage (`D`):**
   - If `armor > 0`:
     - `absorbed = min(armor, D * 0.50)`
     - `armor -= absorbed`
     - `hpDamage = D - absorbed`
   - Else:
     - `hpDamage = D`
   - `hp = max(0, hp - hpDamage)`
2. **Incoming Storm Damage:**
   - Bypasses armor completely (`hp = max(0, hp - stormDamage)`).

### Hit Feedback Events
- **Attacker Feedback:** Emits `HitConfirmed` event (`hpDamage`, `armorBroken`, `isKill`) → triggers crisp white/gold/red crosshair hitmarker + subtle hit tick sound.
- **Victim Feedback:** Emits `DamageTaken` event (`sourceAngle`, `amount`) → flashes directional red arc on HUD pointing toward attacker.

---

## 4. Elimination & Spectator Flow

When `player.hp <= 0`:
1. Set `player.alive = false`, record `placement = remainingAliveCount` (before decrementing `aliveCount`), and increment killer's `kills` counter.
2. Broadcast reliable `PlayerEliminated` event (`victimName`, `killerName`, `weaponId`, `placement`) to update the global Kill Feed and Alive Counter.
3. Scatter victim's inventory onto the ground ([06-loot-inventory-and-destructibles.md](06-loot-inventory-and-destructibles.md)).
4. **Spectator Camera:**
   - Eliminated human peer automatically attaches camera to their **killer** (or nearest living contender if killed by Storm/Barrel).
   - Pressing `Left/Right` or clicking HUD arrows cycles through remaining living contenders (`25` down to `2`) until `MATCH_OVER`.
