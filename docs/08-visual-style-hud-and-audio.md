# 08 — Visual Style, HUD & Procedural Audio

> **Parent Index:** [README.md](../README.md) | **Prev:** [07-ai-bots-and-lobby-backfill.md](07-ai-bots-and-lobby-backfill.md)

## 1. Minimalist `.io` Visual Language

Inspired by clean vector `.io` shooters ([Minimalist Reference](../README.md)): high figure-ground contrast, crisp `2–3 px` dark outlines, zero noisy textures, and instant visual readability at `60+ FPS`.

### Core Color Tokens
| Element | Color / Style | Purpose |
| :--- | :--- | :--- |
| **Battlefield Floor** | `#3a483e` with `#323f36` `80px` grid lines | Low-fatigue olive-slate backdrop so bullets and loot pop |
| **Solid Walls / Containers** | `#64748b` / `#475569` + `6px` drop shadow | Clear height/depth cue without 3D sprites |
| **Wooden Crates** | `#b4844e` with diagonal plank cross & `#2b2118` border | Instantly recognizable breakable loot source |
| **Explosive Barrels** | `#dc2626` circle with `#fca5a5` hazard stripe | Unmistakable danger prop |
| **Stealth Bushes** | `#2f6f44` overlapping 3-circle cluster (`alpha 1.0 -> 0.35`) | Soft organic cover silhouette |
| **Storm Zone** | `#ef4444` border + `rgba(220, 38, 38, 0.24)` outside tint | High-urgency danger perimeter |
| **Loot Pickups** | Glowing outer ring by type: Green (Meds), Cyan (Armor), Amber (Ammo), Gold/White (Guns) | Sub-second peripheral recognition |

### Canvas Draw Order (Back-to-Front)
1. Grid floor + POI floor markings (concrete pads, road stripes)
2. Ground loot pickups + subtle pulsing rarity rings
3. Shadows (players, crates, walls, parachute drop shadows)
4. Lower props: Rocks, wooden crates, explosive barrels, walls
5. Player bodies (colored circle + two hand circles gripping vector weapon silhouette)
6. Bullets (glowing core + `24 px` tapered motion trail) & grenades
7. Smoke clouds & particle bursts (muzzle flash, crate splinters, explosion shockwave)
8. Stealth bushes (drawn **above** players so hidden contenders are genuinely concealed)
9. Storm overlay + floating interact prompts (`[E] Swap`) + crosshair & reload arc

---

## 2. Camera, Screen Shake & Juice

- **Camera Follow:** Exponential smooth lerp (`alpha = 1 - exp(-12 * dt)`) centered on local player, with subtle `12%` mouse-look offset toward aim direction so you can see slightly farther where you're aiming.
- **Trauma Screen Shake:** Decaying trauma value (`0..1`) triggered by firing heavy weapons (Shotgun/Sniper), taking damage, or nearby barrel/frag explosions (`maxOffset = 10 px`).
- **Hitmarkers & Floating Feedback:** Crisp 4-tick `X` flash around crosshair (`white` = HP hit, `cyan` = armor hit, `red` = elimination) + directional red vignette arc pointing toward damage source.

---

## 3. HUD & Screen Architecture

```text
+-----------------------------------------------------------------------+
| [Minimap 160x160]          [Storm Timer: 0:18]     [Alive: 14 | Kills: 3] |
|  (Zones + Plane)                                    [Kill Feed (top 4)] |
|                                                                       |
|                              (Crosshair)                              |
|                            (Reload Arc)                               |
|                                                                       |
|               [HP Bar =========]  [Armor Bar =====]                   |
|        [1: AR] [2: Shot] [3: Fist] [4: Frag] [5: Band x3] [6: Med x1] |
+-----------------------------------------------------------------------+
```

### Screens
1. **Main Lobby Overlay:**
   - Nickname input + 8-color avatar swatch picker.
   - **Play Solo (vs 24 Bots)** primary CTA.
   - **Host P2P Room** (generates shareable room code/URL, lists connected players, **Start Match** button).
   - **Join P2P Room** (enter code or auto-join via `?room=` query param).
   - Compact **Lifetime Stats** card (Matches, Wins, Eliminations, Best Placement).
2. **In-Match HUD:** Lightweight HTML/CSS overlay pinned to corners (non-blocking `pointer-events: none` except Spectator buttons), updating reactively only when values change.
3. **End-of-Match / Victory Overlay:** Placement badge (`#1 VICTORY ROYALE` or `#7 / 25`), kills, damage dealt, survival time, and **Play Again / Back to Lobby** buttons.

---

## 4. Procedural Web Audio Synthesizer (`src/audio/synthAudio.ts`)

Zero audio files required—all sounds are synthesized on-demand via Web Audio API nodes (`OscillatorNode`, `GainNode`, `BiquadFilterNode`, white-noise `AudioBuffer`) unlocked on the first user click:

| Sound Event | Synthesis Recipe | Distance Attenuation |
| :--- | :--- | :--- |
| **Pistol / AR / SMG Shot** | Short burst filtered white noise (`1200–2800 Hz` bandpass) + fast pitch-drop triangle thump (`180 -> 55 Hz`, `60–110 ms`) | Full volume `<= 250 u`, linear rolloff silent at `1100 u` |
| **Shotgun Blast** | Wide low-pass noise (`900 Hz`, `160 ms`) + heavy sub-kick (`130 -> 38 Hz`) | `1200 u` max audible range |
| **Sniper Crack** | Sharp high-Q noise snap + metallic tail ring (`600 Hz`, `220 ms`) | `1500 u` max audible range |
| **Hitmarker Tick** | Ultra-short `18 ms` sine ping (`1400 Hz` HP, `1900 Hz` Armor, `2400 Hz` Kill chord) | Local attacker only |
| **Crate Break / Barrel Boom** | Bandpass noise crunch (`500 Hz`, `120 ms`) / deep low-pass rumble (`140 Hz`, `480 ms`) | Attenuated by distance |
| **Dash Whoosh** | Swept bandpass noise (`300 -> 1400 Hz`, `140 ms`) | `550 u` audible range |
| **Storm Outside Hum** | Continuous low-pass pink/white noise (`240 Hz`) modulated gently while outside safe zone | Local player only |

---

## 5. `localStorage` Persistence Schema

Stored under key `br_minimalist_profile_v1`:

```json
{
  "version": 1,
  "nickname": "Player",
  "color": "#3b82f6",
  "muted": false,
  "stats": {
    "matchesPlayed": 0,
    "wins": 0,
    "totalKills": 0,
    "bestPlacement": 25
  }
}
```
