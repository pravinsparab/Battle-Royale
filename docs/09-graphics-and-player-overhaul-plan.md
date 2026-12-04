# 09 — Graphics & Player Visual Overhaul Plan

> **Parent Index:** [README.md](../README.md) | **Prev:** [08-visual-style-hud-and-audio.md](08-visual-style-hud-and-audio.md)

> **Status:** Implemented — G0–G4 (all phases). Implementation plan: [`docs/superpowers/plans/2026-12-04-graphics-player-overhaul.md`](superpowers/plans/2026-12-04-graphics-player-overhaul.md). Automated: 162 tests green, production build green. Headless Chrome smoke (GPU, 1280×800): 60 FPS on High, 56 FPS on Low, no runtime errors. Manual visual and P2P checks are still pending.

## 0. Where the visuals stand today

The game is fully playable and already has a clean, readable vector look. A review of `src/render/` found these gaps:

| Area | Current state (file) | Gap |
| :--- | :--- | :--- |
| **Player body** | Static top-down disc + skin decal + 2 hand circles (`playerSkins.ts`, `itemIcons.ts#drawHeldItemInHands`) | No animation at all: no walk cycle, recoil, hit flash, idle breathing, or death. Aim snaps instantly. The body reads as a "sticker" sliding over the floor. |
| **Other players** | Name text only (`entityRenderer.ts#renderPlayerAvatar`) | A comment mentions a mini health bar, but none is drawn. Enemy vs. local is distinguished only by a white outline. |
| **Weapons** | Flat rectangles, same hand pose per gun | No muzzle flash shape (only a yellow dot particle), no recoil kick, no shell casings, no reload or throw pose. |
| **Combat feedback** | Hitmarker X + damage arc (`EffectsPool`) | No impact sparks on walls/rocks, no hit particles on players, no floating damage numbers, no kill/elimination burst. |
| **World floor** | Single flat fill + 80px grid (`worldRenderer.ts`) | No ground variation (grass tufts, cracks, dirt patches), and POIs have no floor pads or roads. Every frame redraws the full `3200²` base rect and every water zone without culling. |
| **Props** | Walls are flat rects with a 6px offset shadow; rocks are stacked circles | No soft/ambient shadows, no top-face/side-face height illusion, bushes never sway. |
| **Storm** | Static red tint + red stroke | Doesn't feel threatening: no animated edge, no particles, no screen tint/pulse while inside it. |
| **Lighting / mood** | None | No vignette, no colour grading per biome, no time-of-day. |
| **Camera** | Lerp follow + trauma shake + 45px aim look-ahead (`camera.ts`) | No zoom (sniper scope, parachute drop zoom-out), and the shake is translation-only with no rotation. |
| **Perf hygiene** | `ctx.save/restore` + `arc` per particle; `createLinearGradient` per bullet per frame; particles spliced from arrays | This will stutter once effects are scaled up, so it has to be fixed **before** adding juice. |

**Constraint to keep:** zero external art assets, with everything drawn procedurally on Canvas 2D (pillar #1). Everything below respects that. The `sim/` layer stays untouched unless noted, because graphics are presentation-only and must not affect determinism or netcode.

---

## Phase G0 — Rendering foundation (do first) — ✅ implemented

Goal: headroom for everything else, so 60 FPS holds with 25 players plus heavy effects on mid-range laptops.

1. **Pooled particle system:** replace `VisualParticle[]` + `splice` with a fixed-size struct-of-arrays pool (`Float32Array` x/y/vx/vy/life, ring-buffer allocation). Batch-draw by colour: one `beginPath`, many `arc`/`rect`, one `fill`. No per-particle `save/restore`.
2. **Cached bullet trail sprites:** pre-render one tapered glow trail per projectile colour to an `OffscreenCanvas`, then `drawImage` it rotated. This removes the per-frame gradients.
3. **Chunked static-world cache:** bake floor, ground decals, water banks, bridges, POI labels and wall shadows into `512×512` offscreen chunks on match start (lazy, LRU of about 16 chunks). Per frame, blit only the visible chunks. Animated water overlays stay live.
4. **Layered render pipeline:** formalise the draw order from doc 08 as an explicit `RenderLayer[]` list in a new `render/pipeline.ts`, so new layers (decals, lighting, post-FX) slot in without editing `main.ts#renderFrame`.
5. **Quality setting** (`Low / Medium / High`, stored in `storage.ts`) to gate particle counts, chunk cache, lighting and post-FX. Auto-drop one level when frame time averages >20 ms for 3 s.
6. **Debug overlay** (`F3`): FPS, frame ms, particle count, chunk cache hits. This is needed to verify every later phase.

**Exit:** a stress scene (25 bots fighting + 3 barrel chain explosions) holds ≥60 FPS on High and ≥45 FPS on integrated GPU at Medium.

---

## Phase G1 — Player character overhaul (headline item) — ✅ implemented

Goal: the player should feel alive, weighty and readable at a glance. All of this is driven by render-side state derived from snapshots plus `SimEvent`s, with no netcode changes.

### 1.1 Per-player animation state (`render/playerAnimator.ts`, new)
Keep a `Map<playerId, AnimState>` on the client:
- `smoothAim` (angular lerp toward `aimAngle` with ~25 rad/s cap, so remote players don't jitter between 20 Hz snapshots)
- `velocity` (derived from interpolated position delta) → `walkPhase`, `lean`
- `recoil` (spring, kicked by `SHOT_FIRED` for that owner, scaled per weapon)
- `hitFlash` (0.08 s white flash on `DAMAGE_TAKEN`)
- `squash` (dash/land squash-and-stretch)
- `spawnT` / `deathT` for intro and outro tweens

### 1.2 Body & motion
- **Walk cycle:** hands bob and alternate (±2–3 px along the aim axis) with `walkPhase`. Shoulders counter-swing, and the backpack sways lightly. Idle gets a slow 0.6 Hz "breathing" scale of ±1.5%.
- **Lean:** the body tilts a few degrees toward the strafe direction and squashes 6% along the movement axis when sprinting.
- **Dash:** 3–4 fading afterimage silhouettes in the player colour plus stretch along the dash vector. Replaces the current white ring.
- **Footstep dust:** small biome-coloured puffs every stride on land, and splash droplets in water (extends the existing ripple rings).
- **Landing:** a parachute touchdown gives a dust ring plus squash. The canopy collapses with a 0.3 s fold animation instead of vanishing.

### 1.3 Weapons in hand
- **Distinct silhouettes:** redraw each gun with 2-tone shading, a top highlight line, and a stock, grip and sight so the five guns are identifiable at 1× zoom (pistol one-handed, sniper long with a scope, shotgun pump, etc.).
- **Hand poses per weapon class:** one-hand pistol, two-hand rifle, shotgun pump hand that animates on each shot, and a wind-up/throw arc for grenades.
- **Recoil:** weapon and hands kick back along −X by `recoil` px, and the body rotates slightly. The sniper also gets a short muzzle rise.
- **Muzzle flash:** a 3–5 point star polygon plus an additive glow sprite for 2 frames, sized per weapon, replacing the yellow dot.
- **Shell casings:** tiny brass rects ejected sideways that tumble and fade (Medium+ quality only).
- **Reload animation:** the mag drops out (a small rect falls away), the hand moves to the mag well, and the gun tilts 15°. It uses the existing reload timer.
- **Heal animation:** a bandage-wrap circle motion for bandages, and a green "+" pulse ring on completion.

### 1.4 Readability & identity
- **Enemy health pip:** a thin 2-segment bar (HP + armor colour) under the name, shown only when damaged in the last 3 s. Keeps the clean look.
- **Team / local marker:** a soft ground halo under the local player (player colour, 20% alpha) instead of relying on the white outline only.
- **Rarity-tinted armor:** vest level 1/2/3 adds visible plate segments on the shoulders/back, not just the colour rim.
- **Skins 2.0:** give each of the 6 skins (`ranger, striker, phantom, juggernaut, ace, viper`) a unique *animated* detail: Striker visor scanline shimmer, Phantom optics glow pulse, Viper fins flicker, Juggernaut heavier walk bob, Ace scarf trail, Ranger antenna sway.
- **Name tags:** pill background with an outline (better contrast on desert), plus a kill-streak crown icon for the current kill leader.

### 1.5 Hit, death & elimination
- **Hit reaction:** white flash, a 2 px knock-back offset in the hit direction, and biome-neutral "spark" chips in the player colour (no gore, keeps the `.io` tone).
- **Armor break:** cyan shard burst plus a ring crack when armor hits 0.
- **Death:** body pops into 6–8 coloured fragments with a shockwave ring. Leaves a faded "tombstone" marker (player-coloured X) that despawns after 20 s and anchors the death-drop loot.
- **Local damage feedback:** red screen-edge vignette scaled by missing HP, plus a heartbeat pulse below 25 HP.

**Exit:** side-by-side capture shows walking, shooting, reloading, dashing and dying all reading clearly without the HUD, and remote players rotate smoothly at 20 Hz snapshots.

---

## Phase G2 — Combat effects & juice — ✅ implemented

- **Impact sparks:** bullets hitting walls/rocks/crates spawn material-specific particles (grey chips, wood splinters, metal sparks). Needs a new `SimEvent` `PROJECTILE_IMPACT {x,y,material}` — the only sim-side change in this plan, and an additive event, so it's safe for P2P.
- **Bullet trails:** additive glow core, and per-weapon colour/length (sniper gets a long thin white tracer that lingers 0.15 s).
- **Explosions:** layered flash disc → fireball particles → smoke puffs that linger 2 s → a scorch decal left on the floor for 30 s.
- **Floating damage numbers** (toggle in settings): white for HP, cyan for armor, gold for headshot-style crits if added later.
- **Crate break:** planks fly out rotating (rect particles with angular velocity) instead of round dots.
- **Smoke grenade:** replace the flat grey disc with 10–14 overlapping drifting puff circles at varying alpha (still occludes fully).
- **Hit-stop:** a 30–50 ms render-time freeze on your own kills only (render-time only, never sim).
- **Kill confirmation:** a red X ring plus a "+1" pop at the victim position, synced with the existing hitmarker.

---

## Phase G3 — World, environment & atmosphere — ✅ implemented

- **Ground detail decals** (baked into G0 chunks, seeded from the map seed so all peers match): grass tufts and flowers (river/plantation), cracks and pebbles (desert), sand ripples on beaches, dirt paths connecting POIs.
- **POI floors:** concrete pads, painted lines and roads under building clusters so towns read as places, not just labels.
- **Walls with height:** draw a darker "side face" strip on the south edge plus a lighter top face, and give shadows a soft blur (pre-rendered in the chunk).
- **Rocks:** irregular seeded polygons instead of perfect circles, with 2-tone faceting.
- **Bushes:** gentle sway (sinusoidal leaf offset), and a rustle shake plus leaf particles when someone moves inside them. This is also a gameplay tell.
- **Trees (visual-only canopy):** large semi-transparent canopy circles that fade out when the local player is beneath.
- **Water:** animated caustic shimmer pattern (pre-rendered tile scrolled slowly), foam lines along shores, and wake trails behind swimming players.
- **Storm 2.0:** animated wavy edge (sin-displaced polyline), drifting red-purple particles outside the zone, inner-edge glow, a screen desaturation plus purple tint while the player is outside, and an edge "warning" pulse during SHRINK.
- **Ambient particles:** biome-specific dust motes, falling leaves and sea spray at low density.
- **Biome colour grading + vignette:** a cheap full-screen gradient overlay per biome (warm desert, humid green plantation, cool islands).
- **Optional time-of-day per match** (dusk/night variant): darkened world plus a radial "flashlight" vision cone that ties into the existing vision overlay. Gate behind the High quality setting.

---

## Phase G4 — Camera, HUD & UI polish — ✅ implemented

- **Dynamic zoom:** zoom out during flight/parachute (smooth 0.6×→1×), slight zoom-in while scoped with the sniper (aim-down-sights look-ahead grows to ~180 px), and zoom out briefly on big explosions.
- **Rotational shake** component plus directional kick (shake biased opposite to the firing direction).
- **Crosshair per weapon:** dynamic spread ring that expands with movement/firing and reflects the actual `spread` from `WEAPON_SPECS`. Sniper gets a scope reticle.
- **Off-screen indicators:** arrows for recently-heard gunfire (reuse audio distance), and storm direction when outside.
- **Minimap:** player-coloured dot with a facing wedge, ping animation for the safe-zone change, and a dashed flight path.
- **HUD styling:** custom display font (bundled locally, not CDN), vector item icons in hotbar slots (reuse `itemIcons.ts` via a small canvas per slot), animated HP bar drain (white "damage taken" trailing segment), and a kill-feed with weapon icons.
- **Lobby:** a live animated preview of the chosen skin/colour (walk cycle from G1), map thumbnails rendered from the real map generator.
- **Victory screen:** confetti in the player colour, slow-mo zoom on the winner, and match stats.

---

## Suggested order & sizing

| Phase | Effort | Dependency | Impact |
| :--- | :--- | :--- | :--- |
| G0 Foundation | M (2–3 days) | — | Enables everything; fixes latent perf issues |
| **G1 Player overhaul** | **L (4–6 days)** | G0 particles | **Highest perceived quality jump** |
| G2 Combat juice | M (2–3 days) | G0, G1 recoil | Big game-feel win |
| G3 World & atmosphere | L (4–5 days) | G0 chunk cache | Makes maps feel like places |
| G4 Camera & HUD | M (2–3 days) | G1 | Polish & readability |

**Recommended first slice (one PR):** G0 items 1–2 + G1.1, G1.2 walk cycle and G1.3 recoil/muzzle flash. This is the smallest change that makes the game *look* different on first launch.

## Verification for each phase
- `npm run typecheck && npm test` stays green (sim untouched except the additive `PROJECTILE_IMPACT` event, which gets a unit test).
- F3 overlay perf budget is checked against the stress scene.
- A P2P check with 2 tabs confirms remote players animate smoothly and nothing visual desyncs (all decals are seeded from the map seed).
- Screenshots per biome × quality level are attached to each PR.
