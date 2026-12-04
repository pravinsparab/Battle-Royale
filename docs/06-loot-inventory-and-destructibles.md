# 06 — Loot, Inventory & Destructibles

> **Parent Index:** [README.md](../README.md) | **Prev:** [05-weapons-ballistics-and-combat.md](05-weapons-ballistics-and-combat.md)

## 1. Six-Slot Inventory Architecture

| Slot | Key | Contents | Stack / Capacity |
| :--- | :--- | :--- | :--- |
| **Slot 1** | `1` | Primary Weapon A (any gun) | `1` weapon + current mag |
| **Slot 2** | `2` | Primary Weapon B (any gun) | `1` weapon + current mag |
| **Slot 3** | `3` | Melee (Fists) — permanent fallback | Always equipped on land |
| **Slot 4** | `4` | Throwable (Frag or Smoke Grenade) | Up to `3` of active type |
| **Slot 5** | `5` | Bandage (`+20 HP`, `1.8 s` channel) | Up to `5` |
| **Slot 6** | `6` | Medkit (`+75 HP`, `3.5 s` channel) | Up to `2` |
| **Passive** | `—` | Armor Vest (Light `+50` / Heavy `+100`) & Shared Ammo Reserves | Auto-tracked up to caps |

### Ammo Pool Caps (4 Simple Calibers)
- **Light (`9mm` — Pistol / SMG):** Max `150`
- **Shells (`12g` — Shotgun):** Max `30`
- **Rifle (`5.56` — Assault Rifle):** Max `120`
- **Heavy (`7.62` — Sniper):** Max `20`

---

## 2. Pickup & Swap Mechanics

### Smart Auto-Pickup (Walk Over within `32` u)
To keep `.io` pacing fast without tedious menu clicking, walking over these items picks them up automatically if under capacity:
- **Ammo stacks** (when matching gun is held or reserve `< cap`).
- **Armor Vests** (auto-equips if pickup grants higher total remaining armor than current).
- **Bandages / Medkits / Matching Throwables** (while below slot cap).
- **Primary Gun Auto-Fill:** If Slot 1 or Slot 2 is empty, walking over a gun equips it into the empty slot automatically.

### Manual Swap (`E` or `F`)
- When both Gun Slots (`1` and `2`) are full, walking near a ground weapon shows a floating minimalist prompt (`[E] Swap for Sniper`).
- Pressing `E`/`F` drops the currently held gun (or Slot 1 if holding Melee/Meds) onto the ground and equips the new weapon with its remaining magazine intact.

---

## 3. Destructible Environment Props

### Breakable Wooden Crates
- **HP:** `60 HP` (takes full melee `24` or bullet damage—encourages punching early crates to save ammo!).
- **Visual Feedback:** Brief white hit-flash + subtle shrink/jitter (`2 px`) on each hit; bursts into 4–6 fading wood-chip squares upon breaking.
- **Loot Drop Weights (on break, drops 2 items pushed apart by `24` u):**
  - `65%` Weapon Roll (`Pistol 30%`, `SMG 28%`, `Shotgun 20%`, `AR 16%`, `Sniper 6%`) + `1` matching ammo stack.
  - `35%` Utility Roll (`Light Armor 30%`, `Heavy Armor 12%`, `Bandages x2 30%`, `Medkit 12%`, `Frag/Smoke x1 16%`).

### Explosive Red Barrels
- **HP:** `45 HP` (`radius = 18` u).
- **Detonation Rules:**
  - Reaching `0 HP` triggers an immediate explosion (`radius = 155` u, max `95` damage at center scaling linearly to `25` at edge).
  - **Chain Reactions:** Neighboring barrels inside the blast radius take `60` damage after a `100 ms` delay (`2` ticks), creating dramatic staggered chain explosions in Cargo Yard and Fuel Depot.
  - **Destruction:** Breaks nearby crates and damages any contender (including the shooter if too close).

---

## 4. Elimination Loot Drops ("Death Pinata")

When any contender is eliminated:
- Drop all carried **Primary Guns** (with current mag), **remaining Ammo** (50% of reserve, minimum 1 mag), **remaining Bandages/Medkits/Throwables**, and **+25 Armor repair plate** if they wore armor.
- Distribute dropped pickups in a neat radial ring (`radius = 28–46` u around death point, clamped out of solid walls) so multiple items never overlap invisibly on the same pixel.
