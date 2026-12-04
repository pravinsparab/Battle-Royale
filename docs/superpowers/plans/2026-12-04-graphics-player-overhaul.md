# Graphics & Player Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement phases G0–G4 of the graphics spec: a faster render foundation, an animated and readable player, combat juice, a richer world, and camera/HUD polish.

**Architecture:** All work lives in `src/render/` (plus small `ui/` and `main.ts` wiring). A new `GameRenderer` owns the camera, effects, animator, caches and an ordered `RenderPipeline` of layers, so `main.ts` only samples input and calls `renderMatch`. The render code derives animation state from interpolated snapshots and `SimEvent`s. The single sim change is an additive `PROJECTILE_IMPACT` event.

**Tech Stack:** TypeScript 5 (strict, `noUnusedLocals`), Vite 6, Canvas 2D, Vitest 3 (node environment, no DOM — render tests target pure logic and stub contexts).

**Spec:** `docs/09-graphics-and-player-overhaul-plan.md`

## Global Constraints

- Zero external art/audio assets and no CDN loads. Everything is drawn procedurally. The one exception is the HUD font, which must be **bundled locally** via an npm `@fontsource/*` package.
- `src/sim/` stays DOM-free and deterministic. The only sim change is the additive `PROJECTILE_IMPACT` event (Task 14).
- Render randomness that must match across peers (decals, rocks, canopies) uses a **separate** `SeededRng(map.seed ^ <salt>)` and never the sim's RNG.
- Hit-stop is a render-time freeze only, never sim time.
- No gore: hit and death effects use the player colour and neutral sparks.
- Performance budget: stress scene (25 bots fighting + 3 chained barrel explosions) ≥ 60 FPS on High, ≥ 45 FPS on integrated GPU at Medium.
- Auto quality: drop one level when frame time averages > 20 ms for 3 s.
- Chunk size `512×512`, LRU of 16 chunks. Aim turn cap `25 rad/s`. Hit flash `0.08 s`. Enemy health pip shows for `3 s` after damage. Tombstone lifetime `20 s`, scorch `30 s`. Muzzle flash lasts 2 frames. Hit-stop `30–50 ms` (use 40 ms) on own kills only. Smoke = 10–14 puffs. Sniper tracer lingers `0.15 s`. Sniper scope look-ahead `~180 px`. Flight zoom `0.6× → 1×`.
- Every task ends green on: `npm run typecheck && npm test && npm run build`.

## Review Focus

1. **Cursor aim under zoom/shake.** When the camera zoom ≠ 1 (flight, scope, explosion), the bullet must still go where the cursor points → `Camera.screenToWorld` test in Task 18.
2. **Players leaving and re-entering view** (AOI culling, bushes, spectate switch). A remote player who reappears far away must not "swim" across the map or fire a burst of footsteps → stale-reset test in Task 7.
3. **New match / Play Again / map change.** Chunks, decals, tombstones, animator state and particles from the previous match must not leak in → `GameRenderer.resetForMatch` and `WorldChunkCache.setContext` tests in Tasks 4 and 6.
4. **Tab backgrounded or alt-tabbed.** The giant first frame after returning must not trigger a false auto-downgrade → `QualityGovernor` ignores frames > 250 ms (Task 1).
5. **DPR / window resize** (moving between monitors). Cached chunks must re-bake at the new scale instead of rendering blurry → the cache context key includes the bake scale (Task 4).

---

## File Map

| File | Responsibility |
| :--- | :--- |
| `src/render/quality.ts` (new) | `GraphicsQuality`, presets, auto-downgrade governor |
| `src/render/particlePool.ts` (new) | Struct-of-arrays pooled particles, batched draw |
| `src/render/spriteCache.ts` (new) | `CanvasFactory`, cached trail/glow sprites |
| `src/render/chunkCache.ts` (new) | Visible chunk math, LRU, baked world chunks |
| `src/render/pipeline.ts` (new) | `RenderFrame`, `RenderLayer`, `RenderPipeline` |
| `src/render/gameRenderer.ts` (new) | Owns all render state; builds layers; `renderMatch` |
| `src/render/debugOverlay.ts` (new) | `FrameStats`, F3 overlay |
| `src/render/playerAnimator.ts` (new) | Per-player animation state from snapshots + events |
| `src/render/handPoses.ts` (new) | Pure hand/gun pose math per held item |
| `src/render/decals.ts` (new) | Transient world decals (tombstones, scorches) |
| `src/render/floatingText.ts` (new) | Damage numbers / "+1" pops |
| `src/render/groundDecals.ts` (new) | Seeded static ground detail, POI pads, paths, canopies, rock polygons |
| `src/render/stormFx.ts` (new) | Wavy storm edge geometry + storm particles |
| `src/render/indicators.ts` (new) | Off-screen edge indicator math |
| `src/render/confetti.ts` (new) | Victory confetti + winner slow-mo state |
| Modified | `entityRenderer.ts`, `playerSkins.ts`, `itemIcons.ts`, `worldRenderer.ts`, `camera.ts`, `minimapRenderer.ts`, `main.ts`, `ui/storage.ts`, `ui/lobby.ts`, `ui/hud.ts`, `styles.css`, `sim/types.ts`, `sim/combat.ts` |
| Tests | `tests/render/*.test.ts`, `tests/sim.test.ts` |

---

# Phase G0 — Rendering Foundation

### Task 1: Quality presets, governor & settings

**Files:**
- Create: `src/render/quality.ts`, `tests/render/quality.test.ts`
- Modify: `src/ui/storage.ts`, `src/ui/lobby.ts`, `src/styles.css`

**Interfaces:**
- Produces:
  - `type GraphicsQuality = 'low' | 'medium' | 'high'`
  - `interface QualityPreset { maxParticles: number; casings: boolean; chunkCache: boolean; ambient: boolean; postFx: boolean; duskVariant: boolean }`
  - `QUALITY_PRESETS: Record<GraphicsQuality, QualityPreset>`. Values: low `{300,false,false,false,false,false}`, medium `{900,true,true,true,true,false}`, high `{2000,true,true,true,true,true}`.
  - `class QualityGovernor { constructor(initial: GraphicsQuality, autoAdjust: boolean); get quality(): GraphicsQuality; recordFrame(frameMs: number): GraphicsQuality; reset(q: GraphicsQuality): void }`
  - `PlayerProfile` gains `graphicsQuality: GraphicsQuality` (default `'high'`) and `showDamageNumbers: boolean` (default `true`). Keep `version: 1`; the loader fills in missing fields.
  - `LobbyCallbacks.onSettingsChange(profile: PlayerProfile): void`

- [ ] **Step 1: Write failing tests** in `tests/render/quality.test.ts`:
  - `drops one level after 3 s averaging > 20 ms`: start `'high'`, feed 130 frames of 25 ms → `quality === 'medium'`.
  - `does not drop when average ≤ 20 ms`: 200 frames of 19 ms → `'high'`.
  - `ignores backgrounded frames > 250 ms`: 1 frame of 4000 ms then 100 frames of 16 ms → `'high'`.
  - `never drops below low and never raises`: start `'low'`, 300 frames of 40 ms → `'low'`.
  - `autoAdjust false never changes`.
  - `window resets after a downgrade`: 130×25 ms → medium. 10 more frames of 25 ms → still medium (needs a fresh 3 s).
- [ ] **Step 2:** Run `npx vitest run tests/render/quality.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement `quality.ts`.** The governor keeps an accumulated ms sum and duration since the last reset. When the duration reaches ≥ 3000 ms it compares the average to 20 and then resets.
- [ ] **Step 4: Storage + lobby.**
  - Add the two profile fields with defaults in both branches of `loadProfile`.
  - In the lobby, next to `#btn-mute`, add a `<select id="sel-quality">` (Low/Medium/High) and a `<button id="btn-dmgnums" aria-pressed>`. Each persists via `saveProfile` and calls `onSettingsChange`.
  - Style both like `.btn-utility`.
- [ ] **Step 5:** `npm run typecheck && npm test` → PASS.
- [ ] **Step 6:** Commit `feat(render): quality presets, auto governor and graphics settings`.

### Task 2: Pooled particle system

**Files:**
- Create: `src/render/particlePool.ts`, `tests/render/particlePool.test.ts`
- Modify: `src/render/entityRenderer.ts` (`EffectsPool` uses the pool)

**Interfaces:**
- Produces:
  - `SHAPE_CIRCLE = 0`, `SHAPE_RECT = 1` (plain `const` numbers, not `const enum`, because of `isolatedModules`)
  - `interface ParticleSpawn { x: number; y: number; vx: number; vy: number; size: number; color: string; life: number; drag?: number /* per-second multiplier, default 0.006 ≈ old 0.92/frame */; shape?: 0 | 1; rot?: number; vrot?: number; additive?: boolean }`
  - `class ParticlePool { constructor(capacity: number); get count(): number; get capacity(): number; setCapacity(n: number): void; spawn(p: ParticleSpawn): void; update(dt: number): void; forEach(cb: (x: number, y: number, size: number, alpha: number, color: string, shape: number, rot: number, additive: boolean) => void): void; render(ctx: CanvasRenderingContext2D): void; clear(): void }`
  - `EffectsPool` gains `readonly particles: ParticlePool`. The `rings` array stays. `ingestEvents` and `update`/`render` keep their signatures.

- [ ] **Step 1: Write failing tests:**
  - `spawn increments count`
  - `update integrates position`: vx 100, dt 0.1, drag 1 → x += 10
  - `drag reduces speed`: drag 0.5 per second, dt 1 → |v| halves
  - `expired particles are removed`: life 0.1, update 0.2 → count 0
  - `overflow overwrites oldest`: capacity 3, spawn 4 with x=1..4 → count 3, the xs seen by `forEach` are {2,3,4}
  - `alpha = life/maxLife`
  - `clear empties`
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** with `Float32Array`s for numeric fields and a parallel `string[]` for colours. Removal is swap-remove (no `splice`). `render` batches by `(additive, color, alpha rounded to 0.25)`:
  - one `beginPath` per batch, `arc`/`rect` per particle, then one `fill`
  - `globalCompositeOperation = 'lighter'` for additive batches
  - no per-particle `save/restore`
- [ ] **Step 4:** Port the existing `EffectsPool` particle spawns (muzzle, crate, explosion) to `particles.spawn`. Capacity comes from `QUALITY_PRESETS[q].maxParticles` (passed in by `GameRenderer` later; default 2000).
- [ ] **Step 5:** `npm run typecheck && npm test` → PASS.
- [ ] **Step 6:** Commit `perf(render): struct-of-arrays particle pool with batched draw`.

### Task 3: Sprite cache for trails & glows

**Files:**
- Create: `src/render/spriteCache.ts`, `tests/render/spriteCache.test.ts`
- Modify: `src/render/entityRenderer.ts` (projectile loop)

**Interfaces:**
- Produces:
  - `type CanvasFactory = (w: number, h: number) => HTMLCanvasElement | OffscreenCanvas`
  - `defaultCanvasFactory: CanvasFactory` (uses `OffscreenCanvas` when defined, else `document.createElement('canvas')`)
  - `class SpriteCache { constructor(factory?: CanvasFactory); getTrail(color: string, length: number, width: number): CanvasImageSource; getGlow(color: string, radius: number): CanvasImageSource; get size(): number; clear(): void }`

- [ ] **Step 1: Failing tests** with a fake factory returning `{ width, height, getContext: () => stubCtx }`, where the stub has no-op `createLinearGradient`/`createRadialGradient` returning `{addColorStop(){}}`:
  - `same args return same instance; factory called once`
  - `different colour creates a new sprite`
  - `clear resets size to 0`
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.**
  - Key: `` `${kind}|${color}|${length}|${width}` ``.
  - Trail sprite: horizontal tapered gradient, transparent → colour, drawn pointing +X, with the head at the right edge.
  - Glow sprite: radial colour → transparent.
- [ ] **Step 4:** Replace the per-bullet `createLinearGradient` in `renderPlayersAndCombat` with a rotated `drawImage` of `getTrail(p.color, 24, p.radius*1.4)`. Keep the white core dot.
- [ ] **Step 5:** typecheck + test → PASS.
- [ ] **Step 6:** Commit `perf(render): cached trail and glow sprites`.

### Task 4: Chunked static-world cache

**Files:**
- Create: `src/render/chunkCache.ts`, `tests/render/chunkCache.test.ts`
- Modify: `src/render/worldRenderer.ts`

**Interfaces:**
- Consumes: `CanvasFactory` (Task 3)
- Produces:
  - `CHUNK_SIZE = 512`
  - `visibleChunks(left: number, top: number, right: number, bottom: number): { cx: number; cy: number; key: string }[]`. Clamped to world `[0, WORLD_SIZE)`; key is `` `${cx},${cy}` ``.
  - `class LruCache<V> { constructor(max: number, onEvict?: (v: V) => void); get(k: string): V | undefined; set(k: string, v: V): void; clear(): void; get size(): number }`
  - `class WorldChunkCache { constructor(factory: CanvasFactory, bake: (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, worldLeft: number, worldTop: number) => void, max?: number /*16*/); setContext(key: string, scale: number): void; draw(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number): void; hits: number; misses: number }`
  - In `worldRenderer.ts`:
    - `drawStaticWorld(ctx, map, left, top, right, bottom): void` draws the base, islands, grid, static water bands (sand/shallow/deep), bridges, world frame, POI labels and wall + rock shadows.
    - `renderWaterAnimation(ctx, map, left, top, right, bottom, timeSec): void` draws the pond ripple and river current dashes, culled.
    - `renderWorldBackground` is removed.
    - `renderWallsAndRocks` no longer draws shadows.

- [ ] **Step 1: Failing tests:**
  - `visibleChunks(0,0,600,600)` → 4 chunks with keys `0,0 1,0 0,1 1,1`.
  - Negative/oversized bounds clamp: `visibleChunks(-500,-500,100,100)` → `[0,0]`. `visibleChunks(3100,3100,9999,9999)` → `[6,6]`.
  - Fully outside: `visibleChunks(4000,4000,5000,5000)` → `[]`.
  - LRU evicts least-recently-used and calls `onEvict`. A `get` refreshes recency.
  - `WorldChunkCache`:
    - drawing the same view twice bakes once (`misses 4, hits 4`)
    - `setContext('s1_river', 1)` then `setContext('s2_desert', 1)` re-bakes (cleared)
    - `setContext('s1_river', 1)` then `setContext('s1_river', 1.5)` also re-bakes (the scale is part of the key) — **Review Focus 3 & 5**
    - use a stub ctx recording `drawImage` calls
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.**
  - A chunk canvas is `CHUNK_SIZE*scale` square. The bake ctx is `scale(scale)` then `translate(-worldLeft, -worldTop)`.
  - Draw with `drawImage(chunk, wx, wy, CHUNK_SIZE, CHUNK_SIZE)` in world space.
  - Bake scale = `Math.min(devicePixelRatio, 1.5)`.
- [ ] **Step 4: Split `renderWorldBackground`** into the two functions above. Culling: water zones are skipped when their bbox (including the sand bank) is off-view. Low quality calls `drawStaticWorld` directly each frame; Medium/High go through the cache (wired in Task 6).
- [ ] **Step 5:** typecheck + test → PASS.
- [ ] **Step 6:** Commit `perf(render): chunked static world cache`.

### Task 5: Render pipeline & debug overlay

**Files:**
- Create: `src/render/pipeline.ts`, `src/render/debugOverlay.ts`, `tests/render/pipeline.test.ts`

**Interfaces:**
- Produces:
  - `interface RenderFrame { ctx: CanvasRenderingContext2D; snap: WorldSnapshot; map: MapData; focus: SnapshotPlayer | undefined; local: SnapshotPlayer | undefined; viewW: number; viewH: number; left: number; top: number; right: number; bottom: number; dt: number; renderTime: number; quality: QualityPreset; visionRadius: number; mouseX: number; mouseY: number }`
  - `interface RenderLayer { id: string; space: 'world' | 'screen'; enabled?: (f: RenderFrame) => boolean; draw: (f: RenderFrame) => void }`
  - `class RenderPipeline { constructor(layers: RenderLayer[]); layerIds(): string[]; render(f: RenderFrame, applyWorldTransform: (ctx: CanvasRenderingContext2D) => void): void }`
  - `class FrameStats { record(frameMs: number): void; get fps(): number; get avgMs(): number }` (rolling last 60 frames)
  - `drawDebugOverlay(ctx: CanvasRenderingContext2D, stats: FrameStats, info: { particles: number; chunkHits: number; chunkMisses: number; quality: GraphicsQuality }): void`

- [ ] **Step 1: Failing tests:**
  - World layers draw inside one `save`/transform/`restore`, in declared order, before all screen layers.
  - `enabled` returning false skips the layer.
  - `FrameStats` with 60 frames of 16.67 ms → fps ≈ 60 (±0.5). With 61 frames, the first is dropped from the window.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(render): ordered render pipeline and frame stats`.

### Task 6: GameRenderer — move rendering out of main.ts

**Files:**
- Create: `src/render/gameRenderer.ts`, `tests/render/gameRenderer.test.ts`
- Modify: `src/main.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  ```ts
  interface RenderSettings { quality: GraphicsQuality; autoQuality: boolean; showDamageNumbers: boolean }
  interface MatchRenderInput { localId: string; spectateIndex: number; aimAngle: number; mouseX: number; mouseY: number; scoped: boolean; dt: number; frameMs: number }
  class GameRenderer {
    constructor(ctx: CanvasRenderingContext2D, settings: RenderSettings, factory?: CanvasFactory);
    readonly camera: Camera; readonly effects: EffectsPool;
    setSettings(s: RenderSettings): void;
    resetForMatch(map: MapData): void;
    ingestEvents(events: SimEvent[], localId: string): void;
    renderMatch(snap: WorldSnapshot, input: MatchRenderInput): { local?: SnapshotPlayer; spectateTarget?: SnapshotPlayer; focus?: SnapshotPlayer };
    screenToWorld(sx: number, sy: number): { x: number; y: number };
    toggleDebug(): void;
    get matchKey(): string;  // `${seed}_${mapId}`
  }
  ```
  Layer ids in order:
  - world: `world-static`, `water-anim`, `decals`, `loot-props`, `walls-rocks`, `players-combat`, `effects`, `bushes`, `canopies`, `vision`, `storm`, `ambient`
  - screen: `post-fx`, `screen-overlays`, `minimap`, `debug`

  Layers whose feature lands in a later task start as no-op `draw`s.

- [ ] **Step 1: Failing test:**
  - `resetForMatch clears particles, rings, decals and animator, and changes matchKey`. Construct it with a stub 2D context and a fake factory, spawn a particle, call `resetForMatch(mapB)`, and expect `effects.particles.count === 0` and `matchKey === '<seedB>_<mapB>'`. **(Review Focus 3)**
  - `layer order matches the list above`, via a `layerIds()` passthrough.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.**
  - Move `renderFrame`'s body (focus/spectate pick, camera update, vision smoothing, all draw calls) and `handleSimEvents`' trauma logic out of `main.ts` into `GameRenderer`.
  - `main.ts` calls `renderer.resetForMatch(activeMap)` in both `onMatchStart`s, `renderer.ingestEvents` in `handleSimEvents`, and `renderer.renderMatch(...)` in `frame`. It passes the returned `local`/`spectateTarget` to `hud.update`.
  - World-mouse for aim uses `renderer.screenToWorld(mouseScreenX, mouseScreenY)`.
  - `F3` toggles debug.
  - `onSettingsChange` → `renderer.setSettings`.
  - `frameMs` comes from the raw rAF delta before the 0.05 clamp.
- [ ] **Step 4:** typecheck + test + build → PASS. Run `npm run dev`, play a solo match: visuals match pre-refactor, F3 shows FPS/particles/chunk hits.
- [ ] **Step 5:** Commit `refactor(render): GameRenderer owns render state and pipeline`.

---

# Phase G1 — Player Character Overhaul

### Task 7: PlayerAnimator

**Files:**
- Create: `src/render/playerAnimator.ts`, `tests/render/playerAnimator.test.ts`
- Modify: `src/render/gameRenderer.ts` (own it, update each frame, feed events, clear on reset)

**Interfaces:**
- Produces:
  ```ts
  AIM_TURN_RATE = 25; STRIDE_LENGTH = 34; HIT_FLASH_TIME = 0.08; DAMAGE_PIP_WINDOW = 3; STALE_RESET_SEC = 0.5;
  RECOIL_KICK: Record<WeaponId, number> = { fists: 0, pistol: 3, smg: 2, shotgun: 7, ar: 3, sniper: 9 };
  function approachAngle(current: number, target: number, maxStep: number): number; // shortest path, result in (-π, π]
  interface AnimState { id: string; x: number; y: number; smoothAim: number; speed: number; moveAngle: number;
    walkPhase: number; strideAcc: number; lean: number; squash: number; recoil: number; hitFlash: number;
    knockX: number; knockY: number; lastDamagedAt: number; throwT: number; landT: number; canopyFoldT: number;
    dashTrail: { x: number; y: number; age: number }[]; lastSeen: number; prevThrowables: number;
    prevParachuting: boolean; prevArmor: number; prevHealing: boolean; color: string }
  interface AnimCallbacks { onFootstep?(x: number, y: number, inWater: boolean, id: string): void;
    onLand?(x: number, y: number, id: string): void; onArmorBreak?(x: number, y: number, id: string): void;
    onHealComplete?(x: number, y: number, id: string): void }
  class PlayerAnimator { constructor(cb?: AnimCallbacks); get(id: string): AnimState | undefined;
    update(players: SnapshotPlayer[], dt: number, now: number): void; ingestEvents(events: SimEvent[], now: number): void;
    lastPosition(id: string): { x: number; y: number; color: string } | undefined; reset(): void }
  ```
- [ ] **Step 1: Failing tests:**
  - `approachAngle(3.0, -3.0, 0.1)` → `≈ 3.1` (goes through π, not backwards). Result normalized: `approachAngle(3.1, -3.1, 0.2)` → `≈ -3.1`.
  - `smoothAim respects 25 rad/s`: aim 0 → target 1, dt 0.01 → `smoothAim ≈ 0.25`.
  - `walkPhase advances 2π per STRIDE_LENGTH`; `onFootstep fires once per 34 u travelled` (move 100 u in 10 steps → 2 calls); none while `isParachuting` or `inPlane`.
  - `SHOT_FIRED sets recoil to RECOIL_KICK[weapon]` and `recoil < 10% of the kick after 0.15 s` (decay `exp(-18·dt)`).
  - `DAMAGE_TAKEN` → `hitFlash === 0.08`, `lastDamagedAt === now`, knock vector points to `sourceAngle + π` with magnitude 2.
  - `stale reset`: the player is seen, then absent for 0.6 s, then reappears 800 u away → `x` equals the new x, `smoothAim` equals `aimAngle`, and there are no footstep calls. **(Review Focus 2)**
  - `landing`: `isParachuting` true→false fires `onLand` once and sets `landT = 0.3`, `canopyFoldT = 0.3`.
  - `throw`: `inventory.throwableCount` decreasing sets `throwT = 0.3`.
  - `armor break`: `armor` >0 → 0 fires `onArmorBreak`.
  - `heal complete`: `healTimer` >0 → 0 while alive and `hp` increased fires `onHealComplete` once.
  - `dashTrail`: while `dashTimer > 0`, it records ≤ 4 points 0.03 s apart; points older than 0.2 s are dropped.
  - Players absent for > 5 s are deleted from the map.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Velocity comes from the position delta since the last update, not the snapshot `vx`, because interpolated positions are what's drawn. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(render): per-player animation state`.

### Task 8: Hand poses & weapon redraw

**Files:**
- Create: `src/render/handPoses.ts`, `tests/render/handPoses.test.ts`
- Modify: `src/render/itemIcons.ts` (`drawHeldItemInHands` → new signature)

**Interfaces:**
- Produces:
  ```ts
  type HeldKind = GunId | 'fists' | 'throwable' | 'med' | 'booster';
  interface PoseInput { recoil: number; reloadProgress: number | null; throwT: number; healProgress: number | null; walkPhase: number; speed01: number }
  interface HandPose { front: { x: number; y: number }; back: { x: number; y: number }; gunOffsetX: number; gunTilt: number; oneHanded: boolean }
  function heldKindForSlot(activeSlot: number, gunId: GunId | null): HeldKind;
  function getHandPose(kind: HeldKind, input: PoseInput): HandPose;
  function muzzleOffset(gunId: GunId): number; // local +X of barrel tip, matches drawn silhouette
  drawHeldItemInHands(ctx, kind: HeldKind, gunId: GunId | null, throwableType: ThrowableId, playerColor: string, pose: HandPose): void
  ```
- [ ] **Step 1: Failing tests:**
  - `pistol is one-handed; ar/smg/shotgun/sniper are not`.
  - `recoil 5 → gunOffsetX === -5`.
  - `reloadProgress 0.5 → gunTilt ≈ 15° (0.2618 ±0.01)`, and the back hand moves (its y differs from the no-reload pose). With `reloadProgress null`, tilt is 0.
  - `fists walk bob alternates`: front-hand x offset has opposite sign at `walkPhase π/2` vs `3π/2` when `speed01 = 1`. At `speed01 = 0` both are equal.
  - `throwT 0.3 → front hand pulled back (x < idle)`; `throwT 0.1 → forward (x > idle)`.
  - `muzzleOffset('sniper') > muzzleOffset('ar') > muzzleOffset('pistol')`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `handPoses.ts`.
- [ ] **Step 4: Redraw guns in `itemIcons.ts`.** Each gun gets a 2-tone body plus a 1 px top highlight line, a stock, a grip and a sight, so the five read differently at 1× zoom:
  - pistol: short slide, one hand
  - smg: side mag
  - shotgun: wood stock and pump, with the pump hand riding the pump on recoil
  - ar: mag and carry-sight
  - sniper: long barrel with a scope tube

  Hands are drawn at `pose.front`/`pose.back`. The gun is translated by `gunOffsetX` and rotated by `gunTilt`. While reloading, a small mag rect drops: offset y = `+8·reloadProgress`, alpha `1 − reloadProgress`, shown while progress < 0.5.
- [ ] **Step 5:** typecheck + test → PASS.
- [ ] **Step 6:** Commit `feat(render): weapon silhouettes and hand poses`.

### Task 9: Animated body, motion FX & muzzle flash

**Files:**
- Modify: `src/render/entityRenderer.ts` (`renderPlayerAvatar`, `renderParachutingPlayer`, `EffectsPool.ingestEvents`), `src/render/playerSkins.ts`, `src/render/gameRenderer.ts`

**Interfaces:**
- Consumes: `PlayerAnimator`, `getHandPose`, `muzzleOffset`, `ParticlePool`, `SpriteCache.getGlow`
- Produces:
  - `renderPlayerAvatar(ctx, p, anim: AnimState | undefined, isLocal: boolean, timeSec: number, leaderId: string | null)`
  - `drawFighterBody(ctx, skin, color, armorLevel, isLocal, anim: { timeSec: number; walkPhase: number; speed01: number; hitFlash: number })`
  - `EffectsPool.muzzleFlashes: { x: number; y: number; angle: number; size: number; frames: number }[]`

- [ ] **Step 1: Body motion.** All values come from `AnimState`:
  - Rotate by `anim.smoothAim` instead of `p.aimAngle`.
  - Breathing scale `1 + 0.015·sin(2π·0.6·t)` when `speed01 < 0.1`.
  - Lean: rotate `±0.07 rad` toward the strafe component.
  - Squash: scale 0.94 along the move axis at full speed, and 0.85 → 1 over `landT`.
  - Shoulders counter-swing `±1.5 px` with `walkPhase`; backpack sways `±1 px`.
- [ ] **Step 2: Dash afterimages.** Draw each `dashTrail` point as the player silhouette in `p.color` at alpha `0.35·(1 − age/0.2)`. Remove the old white DASH ring from `EffectsPool`.
- [ ] **Step 3: Footsteps & landing via `AnimCallbacks`** (wired in `GameRenderer`):
  - Footstep on land: 2 dust particles in a biome dust colour. Add `dust: string` to `BiomePalette`: river `#6b7f5e`, desert `#d9bf8c`, plantation `#4f6b45`, islands `#cdb88a`.
  - Footstep in water: 3 `#bae6fd` droplets.
  - Landing: a dust ring plus 8 dust particles.
  - Canopy fold: during `canopyFoldT`, keep drawing the canopy scaled `canopyFoldT/0.3` and fading.
- [ ] **Step 4: Muzzle flash.** On `SHOT_FIRED` (not fists), push a flash at `(x + cos·muzzleOffset, y + sin·muzzleOffset)` with `frames = 2`:
  - draw a 4-point star polygon (5-point for shotgun), size by weapon: pistol 8, smg 7, ar 9, shotgun 13, sniper 14
  - plus an additive `getGlow('#fde68a', size*2)`
  - remove the yellow-dot particle

  Decrement `frames` per rendered frame.
- [ ] **Step 5: Shell casings** when `quality.casings` is true: one `SHAPE_RECT` particle per shot (`#d4a017`, size 3, sideways velocity 120 ± 40 perpendicular to aim, `vrot` 15, life 0.6). Shotgun ejects on pump: same, delayed by 0.25 s via a pending list.
- [ ] **Step 6: Heal pose.** Bandage/medkit draws a small wrapping circle motion (hand orbit `r = 4` at 6 Hz) while healing. On `onHealComplete`, draw a green "+" pulse ring.
- [ ] **Step 7:** typecheck + test + build → PASS. In `npm run dev`, verify walking bob, smooth remote turning, dash ghosts, footstep dust, muzzle stars, casings (Medium/High only), reload mag drop and landing dust.
- [ ] **Step 8:** Commit `feat(render): animated fighter body, dash ghosts, muzzle flash and casings`.

### Task 10: Readability — health pips, halo, vest plates, name tags, skin details

**Files:**
- Create: `tests/render/readability.test.ts`
- Modify: `src/render/entityRenderer.ts`, `src/render/playerSkins.ts`

**Interfaces:**
- Produces:
  - `function killLeaderId(players: SnapshotPlayer[]): string | null` — the alive player with the most kills (≥ 1). Ties go to the earlier array index.
  - `function shouldShowHealthPip(anim: AnimState | undefined, now: number): boolean` — `now - lastDamagedAt <= DAMAGE_PIP_WINDOW`.

- [ ] **Step 1: Failing tests:**
  - `killLeaderId`: returns null when nobody has kills; ignores dead players; picks the first on ties.
  - `shouldShowHealthPip`: shown at 2.9 s after damage, hidden at 3.1 s, hidden when there's no anim.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement the two functions in `entityRenderer.ts` (exported). **Step 4:** PASS.
- [ ] **Step 5: Drawing.**
  - **Enemy pip:** a 30×3 bar under the name tag. The HP segment is green → red by ratio; the armor segment uses the vest colour.
  - **Local halo:** a ground disc `r = PLAYER_RADIUS + 10`, player colour at alpha 0.2, under the shadow.
  - **Vest plates:**
    - Lv1: 2 shoulder plates
    - Lv2: plus a back plate
    - Lv3: plus a collar ring, gold-edged
  - **Name tag:** a rounded pill with `rgba(15,23,42,0.6)` fill, 1 px outline and 11 px font. A crown glyph (a 3-point vector polygon, `#facc15`) sits before the name when `id === killLeaderId`.
- [ ] **Step 6: Skin animated details** in `drawFighterBody`, using `anim.timeSec`:
  - Striker: the visor gets a moving 2 px scanline.
  - Phantom: optics alpha `0.6 + 0.4·sin(4t)`.
  - Viper: fins flicker, alternating alpha at 8 Hz.
  - Juggernaut: walk-bob amplitude ×1.6.
  - Ace: a 3-segment scarf trailing −X, swaying with walkPhase.
  - Ranger: an antenna line from (−6,−10) swaying ±0.2 rad.
  - Lobby SVG badges are unchanged.
- [ ] **Step 7:** typecheck + test + build → PASS. Visual check on the desert map (name contrast).
- [ ] **Step 8:** Commit `feat(render): health pips, local halo, vest plates, name pills and skin animations`.

### Task 11: Hit reactions, death & low-HP feedback

**Files:**
- Create: `src/render/decals.ts`, `tests/render/decals.test.ts`
- Modify: `src/render/entityRenderer.ts`, `src/render/gameRenderer.ts`

**Interfaces:**
- Produces:
  ```ts
  type DecalKind = 'tombstone' | 'scorch';
  DECAL_TTL: Record<DecalKind, number> = { tombstone: 20, scorch: 30 };
  class TransientDecals { add(kind: DecalKind, x: number, y: number, color: string, radius?: number): void;
    update(dt: number): void; render(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number): void;
    get count(): number; clear(): void }
  ```
- [ ] **Step 1: Failing tests:**
  - A tombstone expires after 20 s (19.9 → present, 20.1 → gone).
  - A scorch expires after 30 s.
  - Cap at 64 decals (oldest dropped).
  - `clear` empties.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Alpha fades over the final 2 s. **Step 4:** PASS.
- [ ] **Step 5: Effects.**
  - **Hit flash:** when `anim.hitFlash > 0`, overdraw the body silhouette in white at alpha `hitFlash/0.08`. Translate the body by `knock` (decays `exp(-20·dt)` in the animator).
  - **Hit sparks:** on `HIT_CONFIRMED`, 5 particles in the victim colour (looked up via `animator.lastPosition`), with neutral white cores.
  - **Armor break** (`onArmorBreak`): 8 cyan `#38bdf8` rect shards plus a ring.
  - **Death** on `ELIMINATED`, using `animator.lastPosition(victimId)`:
    - 7 fragment particles in the player colour (`SHAPE_RECT`, spinning)
    - a shockwave ring
    - `decals.add('tombstone', x, y, color)`, drawn as a player-coloured X in a dark disc on the `decals` layer
- [ ] **Step 6: Local feedback** on the `post-fx` layer:
  - Red edge vignette (radial gradient, transparent centre) with alpha `0.5·(1 − hp/100)` when hp < 100.
  - Below 25 HP it pulses as a heartbeat at 1.2 Hz: `alpha += 0.15·max(0, sin(2π·1.2t))^4`.
- [ ] **Step 7:** typecheck + test + build → PASS. Visual check: shoot bots, kill one, check the tombstone lasts ~20 s, take damage to < 25 HP.
- [ ] **Step 8:** Commit `feat(render): hit flash, armor break, death burst, tombstones and low-HP vignette`.

---

# Phase G2 — Combat Effects & Juice

### Task 12: `PROJECTILE_IMPACT` sim event

**Files:**
- Modify: `src/sim/types.ts:273-281`, `src/sim/combat.ts` (`stepProjectiles`, `findEarliestSegmentHit`), `tests/sim.test.ts`

**Interfaces:**
- Produces:
  - `type ImpactMaterial = 'stone' | 'rock' | 'wood' | 'metal'`
  - New `SimEvent` union member `{ type: 'PROJECTILE_IMPACT'; x: number; y: number; angle: number; material: ImpactMaterial }`. Mapping: wall → `'stone'`, but `wall.kind === 'container'` → `'metal'`; rock → `'rock'`; crate → `'wood'`; barrel → `'metal'`. Player hits emit nothing (they're covered by `HIT_CONFIRMED`).
  - `HitCandidate` gains `wall?: WallRect`.

- [ ] **Step 1: Failing sim test** `emits PROJECTILE_IMPACT at the wall face`:
  - Build an engine, place the human beside a known wall with a gun equipped (reuse the existing test helpers' pattern), aim at it, and step until an impact event appears.
  - Expect `material` `'stone'` or `'metal'`, and x,y within `bulletRadius + 1` of the wall AABB.
  - Plus: `same seed and inputs produce identical event streams` (run twice, compare `JSON.stringify` of all events over 200 ticks).
- [ ] **Step 2:** `npx vitest run tests/sim.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Impact point = `prev + (cur − prev)·t`; `angle = atan2(vy, vx)`. Emit before the `splice`.
- [ ] **Step 4:** `npm test` → all PASS (existing 10 + new).
- [ ] **Step 5:** Check that `trysteroTransport.ts` forwards events generically (it sends `SimEvent[]` as-is), so no codec change is needed. Note this in the commit body.
- [ ] **Step 6:** Commit `feat(sim): PROJECTILE_IMPACT event for render impact effects`.

### Task 13: Impacts, tracers & crate planks

**Files:**
- Create: `tests/render/tracers.test.ts`
- Modify: `src/render/entityRenderer.ts`

**Interfaces:**
- Produces:
  - `IMPACT_STYLE: Record<ImpactMaterial, { colors: string[]; count: number; shape: 0 | 1; speed: number }>`:
    - stone `{['#94a3b8','#cbd5e1'], 5, rect, 140}`
    - rock `{['#71717a','#a1a1aa'], 5, circle, 120}`
    - wood `{['#b4844e','#8c6234'], 6, rect, 150}`
    - metal `{['#fde68a','#ffffff'], 7, circle, 260, additive}`
  - `class TracerTracker { update(projectiles: Projectile[], dt: number): void; forEachLingering(cb: (x1: number, y1: number, x2: number, y2: number, alpha: number) => void): void; clear(): void }`
    - It tracks projectiles whose `color === WEAPON_SPECS.sniper.color`, recording the first-seen position and the latest position.
    - When one disappears, it lingers 0.15 s as a fading line.

- [ ] **Step 1: Failing tests:**
  - A sniper projectile seen at x=0 then x=500, then gone → `forEachLingering` yields one line (0 → 500) with alpha 1 → after 0.16 s, none.
  - Non-sniper projectiles are ignored.
  - Guard: sniper colour is unique among `WEAPON_SPECS` guns.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Wire.**
  - `PROJECTILE_IMPACT` → spawn the `IMPACT_STYLE` particles in a ±0.9 rad cone around `angle + π`.
  - Draw lingering tracers as 1.5 px white lines.
  - Per-weapon trail length: sniper 60, ar 30, smg 22, pistol 22, shotgun 14, keyed by projectile colour → weapon via a lookup built from `WEAPON_SPECS`.
  - Trails draw additively (`'lighter'`).
  - `CRATE_BROKEN` → 6 `SHAPE_RECT` plank particles (size 6, `vrot` ±10) replacing the round dots.
- [ ] **Step 6:** typecheck + test + build → PASS. Visual check: shoot walls, containers, rocks, crates; sniper tracer.
- [ ] **Step 7:** Commit `feat(render): material impact sparks, sniper tracers and plank debris`.

### Task 14: Explosions, smoke, damage numbers, hit-stop, kill pop

**Files:**
- Create: `src/render/floatingText.ts`, `tests/render/floatingText.test.ts`
- Modify: `src/render/entityRenderer.ts`, `src/render/gameRenderer.ts`

**Interfaces:**
- Produces:
  - `class FloatingTextPool { spawn(text: string, x: number, y: number, color: string, size?: number): void; update(dt: number): void; render(ctx: CanvasRenderingContext2D): void; get count(): number; clear(): void }` — life 0.7 s, rises 40 u, pops scale 1.4 → 1 in the first 0.1 s, cap 48.
  - `GameRenderer` gains `hitStopRemaining: number` (seconds).

- [ ] **Step 1: Failing tests:**
  - A text expires after 0.7 s.
  - y decreases by 40 over its life.
  - Cap 48 drops the oldest.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Explosion layers** on `EXPLOSION`:
  - a white flash disc at radius·0.4 for 0.06 s (additive)
  - 14 fireball particles (existing) made additive
  - 8 smoke puffs (`#475569`, size 14–22, life 2 s, drag strong)
  - `decals.add('scorch', x, y, '#1c1917', radius·0.45)`, drawn as a soft dark radial disc
- [ ] **Step 6: Smoke grenade.** Replace the flat disc with 12 puff circles. Puff offsets are seeded from the smoke id hash. Each drifts `±6 u` with `sin(t + i)`, alpha 0.55–0.8 times the existing fade, and the covering area is unchanged (outer puffs within `s.r`).
- [ ] **Step 7: Damage numbers** (when `settings.showDamageNumbers`): on `HIT_CONFIRMED` with `attackerId === localId`, spawn `round(hpDamage)` at `(x, y−20)`. Colour: white normally, cyan `#38bdf8` when `armorBroken`, red when `isKill`.
- [ ] **Step 8: Hit-stop & kill pop.** On a local `HIT_CONFIRMED` with `isKill`:
  - set `hitStopRemaining = 0.04`; while > 0, `renderMatch` passes `dt = 0` to effects, animator and camera, but still decrements by the real dt
  - spawn a red X ring plus "+1" floating text in `#ef4444` at the victim position
- [ ] **Step 9:** typecheck + test + build → PASS. Visual check: barrel chain, frag, smoke, kills with numbers on/off.
- [ ] **Step 10:** Commit `feat(render): layered explosions, scorch decals, puffy smoke, damage numbers and hit-stop`.

---

# Phase G3 — World & Atmosphere

### Task 15: Seeded ground decals, POI pads, paths & rock polygons

**Files:**
- Create: `src/render/groundDecals.ts`, `tests/render/groundDecals.test.ts`
- Modify: `src/render/worldRenderer.ts` (`drawStaticWorld` draws decals; `renderWallsAndRocks` uses polygons), `src/render/gameRenderer.ts` (generate on `resetForMatch`, pass to bake)

**Interfaces:**
- Produces:
  ```ts
  type GroundDecalKind = 'grass' | 'flower' | 'crack' | 'pebble' | 'ripple' | 'leaf';
  interface GroundDecal { kind: GroundDecalKind; x: number; y: number; size: number; rot: number; tint: number /*0..1*/ }
  interface PoiPad { x: number; y: number; w: number; h: number }
  interface DirtPath { x1: number; y1: number; x2: number; y2: number; width: number }
  interface Canopy { x: number; y: number; r: number }
  interface GroundDetail { decals: GroundDecal[]; pads: PoiPad[]; paths: DirtPath[]; canopies: Canopy[] }
  function generateGroundDetail(map: MapData): GroundDetail;      // SeededRng(map.seed ^ 0x5eed)
  function rockPolygon(rock: RockCircle, seed: number): { x: number; y: number }[]; // 7–9 verts, radius ∈ [0.85r, 1.05r]
  ```
  Kinds per biome:
  - river: grass, flower, pebble
  - desert: crack, pebble, ripple
  - plantation: grass, leaf, flower
  - islands: grass, pebble, plus ripple on shores

  Counts: decals ≈ 900, pads = 1 per POI, sized to the bbox of walls within 260 u of the POI + 40 padding (min 160×160). Paths: a minimum spanning tree over POIs, width 34. Canopies: 0 for desert and ~40 otherwise, never overlapping walls/water and never within 60 u of a POI centre.

- [ ] **Step 1: Failing tests:**
  - `deterministic`: same map → deep-equal output.
  - `different seeds differ`.
  - `biome kinds only`: every desert decal kind is in `{crack, pebble, ripple}`.
  - `no decal or canopy center in water`, via `isPointInWater` from `src/sim/water.ts`.
  - `desert has 0 canopies`.
  - `paths connect all POIs`: `pois.length − 1` paths, and a union-find over the endpoints yields one component.
  - `rockPolygon deterministic and within [0.85r, 1.05r]`.
  - **Determinism guard:** `generateGroundDetail` does not change sim output. Build `SimulationEngine(42, …)`, step 100 ticks with and without calling `generateGroundDetail` first, and compare snapshots.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Use the signature of `isPointInWater` exactly as exported in `src/sim/water.ts`. **Step 4:** PASS.
- [ ] **Step 5: Draw** in `drawStaticWorld` after the grid and before water:
  - paths: biome dust colour, round caps, alpha 0.55
  - pads: concrete `#6b7280` alpha 0.35 with dashed painted lines
  - decals: small vector glyphs
- [ ] **Step 6: Walls with height + soft shadow.**
  - Shadow: in `drawStaticWorld`, draw shadows with `ctx.filter = 'blur(4px)'` when supported (feature-check `'filter' in ctx`), else the current hard shadow.
  - Wall body: draw a south "side face" strip 6 px darker (mix the fill with black 35%) and a 2 px lighter top edge.
  - Rocks: use `rockPolygon` with the 2-tone facet (light polygon offset −0.14r).
- [ ] **Step 7:** typecheck + test + build → PASS. Visual check on all 4 maps; chunk hits stay high in F3.
- [ ] **Step 8:** Commit `feat(render): seeded ground detail, POI pads, paths, soft shadows and faceted rocks`.

### Task 16: Bush sway, rustle & tree canopies

**Files:**
- Modify: `src/render/worldRenderer.ts` (`renderStealthBushes`, new `renderCanopies`), `src/render/gameRenderer.ts`, `tests/render/groundDecals.test.ts`

**Interfaces:**
- Produces:
  - `function bushRustle(bush: BushCircle, players: SnapshotPlayer[], anims: (id: string) => AnimState | undefined): number` — 0..1. It is 1 when any alive player is inside `b.r` with `anim.speed > 40`.
  - `renderCanopies(ctx, canopies: Canopy[], focus: SnapshotPlayer | undefined, left, top, right, bottom, timeSec): void`
- [ ] **Step 1: Failing tests:**
  - `bushRustle` is 1 for a moving player inside, 0 for a stationary one, and 0 for a moving one outside.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Drawing.**
  - Bush sway: each inner leaf circle is offset by `1.5·sin(t·1.3 + b.x·0.01 + i)`.
  - Rustle: amplitude ×3 at 9 Hz plus 1 leaf particle (biome `bushInner`) every 0.15 s while rustling.
  - Canopies: draw on the `canopies` layer as a dark-green circle cluster at alpha 0.85. It drops to 0.25 when the focus player is within `r`, with a smooth 0.2 s fade tracked per canopy index in a `Float32Array`.
- [ ] **Step 6:** typecheck + test + build → PASS. Commit `feat(render): bush sway and rustle tells, tree canopies`.

### Task 17: Water shimmer, foam & swim wakes

**Files:**
- Modify: `src/render/worldRenderer.ts` (`renderWaterAnimation`), `src/render/spriteCache.ts` (add `getCausticTile(): CanvasImageSource`, 128×128, seeded), `src/render/entityRenderer.ts`, `tests/render/spriteCache.test.ts`
- [ ] **Step 1: Failing test:** `getCausticTile` is cached (factory called once across two calls).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement the tile (≈ 14 soft white curved strokes, alpha 0.12) with `SeededRng(1234)`. **Step 4:** PASS.
- [ ] **Step 5: Drawing.**
  - Shimmer: inside each water zone, clip to its deep shape and fill with `createPattern(tile)`, translated by `(t·8, t·5)`.
  - Foam: a 2 px dashed white line at alpha 0.35 along the shallow edge, with `lineDashOffset` animated.
  - Swim wakes: while `p.inWater` and the anim speed > 30, spawn a `#e0f2fe` particle behind the player every 0.08 s (life 0.6, size 3).
  - Low quality skips the shimmer.
- [ ] **Step 6:** typecheck + test + build → PASS. Commit `feat(render): water shimmer, foam lines and swim wakes`.

### Task 18: Storm 2.0

**Files:**
- Create: `src/render/stormFx.ts`, `tests/render/stormFx.test.ts`
- Modify: `src/render/worldRenderer.ts` (`renderStormOverlay`), `src/render/gameRenderer.ts` (post-fx)

**Interfaces:**
- Produces:
  - `function stormEdgePoints(cx: number, cy: number, r: number, timeSec: number, segments: number): { x: number; y: number }[]` — radius `r + 6·sin(8θ + 1.7t) + 3·sin(13θ − 2.3t)`.
  - `function stormSegmentsFor(r: number): number` — `clamp(round(2πr / 24), 48, 720)`.
  - `function outsideStormAmount(p: { x: number; y: number }, storm: StormState): number` — 0 inside, ramps to 1 over 120 u outside.
- [ ] **Step 1: Failing tests:**
  - All edge points are within `[r−9, r+9]` of the centre.
  - The point count equals the segments.
  - `stormSegmentsFor(10) === 48` and `stormSegmentsFor(1e5) === 720`.
  - `outsideStormAmount` is 0 inside, 0.5 at 60 u outside, and 1 at ≥ 120 u.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Drawing.**
  - Storm fill: tint `rgba(124, 58, 237, 0.20)` blended with the existing red, plus the wavy edge path (evenodd).
  - Inner glow: 3 strokes at widths 14/8/3, alphas 0.12/0.25/1.
  - SHRINK pulse: the edge alpha is multiplied by `0.7 + 0.3·sin(6t)` when `subState === 'SHRINK'`.
  - Drifting particles: when `quality.ambient`, spawn red-purple particles just outside the edge in view, ≤ 6 per frame.
  - Post-fx when the local player is outside: a full-screen `rgba(88, 28, 135, 0.18·amount)` overlay, then a `'saturation'` composite with grey at alpha `0.5·amount`. Skip the saturation step on Low.
- [ ] **Step 6:** typecheck + test + build → PASS. Commit `feat(render): animated storm edge, glow, particles and outside-zone grading`.

### Task 19: Ambient particles, biome grading, vignette & dusk variant

**Files:**
- Modify: `src/render/palette.ts`, `src/render/gameRenderer.ts`, `tests/render/quality.test.ts`

**Interfaces:**
- Produces:
  - `BiomePalette` gains `grade: string` (an rgba overlay) and `ambient: { color: string; kind: 'dust' | 'leaf' | 'spray'; perSec: number }`:
    - river: `rgba(56,189,248,0.04)`, dust `#e2e8f0` 6/s
    - desert: `rgba(251,191,36,0.07)`, dust `#fde68a` 10/s
    - plantation: `rgba(34,197,94,0.06)`, leaf `#4ade80` 5/s
    - islands: `rgba(14,165,233,0.05)`, spray `#e0f2fe` 6/s
  - `function isDuskMatch(seed: number, preset: QualityPreset): boolean` — `preset.duskVariant && (seed >>> 0) % 4 === 0`.
- [ ] **Step 1: Failing tests:**
  - `isDuskMatch(8, high) === true`, `isDuskMatch(9, high) === false`, `isDuskMatch(8, medium) === false`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Drawing.**
  - Ambient particles (when `quality.ambient`): spawn in the view rect at `perSec`, with slow drift and life 4 s. Leaves rotate.
  - `post-fx` layer (when `quality.postFx`): biome grade fill, then a radial vignette (transparent at 55% → `rgba(0,0,0,0.35)` at corners).
  - Dusk: a world overlay `rgba(15,23,42,0.45)` with an additive soft "flashlight" cone. The cone is a radial gradient at the focus player, radius = `visionRadius`, alpha cut ±0.6 rad around the aim. It is drawn as the `vision` layer replacement when dusk.
- [ ] **Step 6:** typecheck + test + build → PASS. Visual check: each biome; force dusk by temporarily passing seed 8.
- [ ] **Step 7:** Commit `feat(render): ambient particles, biome grading, vignette and dusk variant`.

---

# Phase G4 — Camera, HUD & UI Polish

### Task 20: Camera zoom, scope & rotational shake

**Files:**
- Modify: `src/render/camera.ts`, `src/render/gameRenderer.ts`, `src/main.ts` (right-mouse `scoped` state + `contextmenu` preventDefault on the canvas), `tests/render/camera.test.ts` (create)

**Interfaces:**
- Produces:
  - `Camera` gains:
    - `zoom: number`, `targetZoom: number`, `rotation: number`
    - `addKick(angle: number, amount: number): void` — biases the shake opposite to `angle`
    - `pulseZoom(delta: number, seconds: number): void`
    - `screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number }`
    - `applyTransform(ctx: CanvasRenderingContext2D, viewW: number, viewH: number): void`
  - `update(targetX, targetY, aimAngle, lookOffset, dt)` keeps its signature and also lerps `zoom → targetZoom` with `1 − exp(−6·dt)`.
  - Rotation shake: `trauma² · 0.035 rad · random(±1)`.
  - Zoom targets set by `GameRenderer`:
    - in plane / parachuting: 0.6, easing to 1.0 on landing
    - scoped (right mouse held with the sniper active): 1.15, look-ahead 180
    - otherwise 1.0, look-ahead 45
    - `EXPLOSION` within 650 u: `pulseZoom(−0.06, 0.25)`
  - Local shots call `addKick(shotAngle, trauma)` instead of only `addTrauma`.
- [ ] **Step 1: Failing tests** — **Review Focus 1**:
  - `screenToWorld` with zoom 1, rotation 0: the centre maps to `(x, y)` and `(0,0)` maps to `(x − w/2, y − h/2)`.
  - With zoom 2: `(w/2 + 100, h/2)` maps to `x + 50`.
  - With rotation 0.1 and zoom 1.5: `screenToWorld` inverts the matrix that `applyTransform` sets. Use a stub ctx recording `translate/rotate/scale`, compose the matrix in the test, and round-trip 3 random points within 1e-6.
  - The zoom lerp converges to the target within 1 s.
  - Trauma 0 → rotation 0.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement.
  - Transform order: `translate(w/2, h/2)`, `rotate(rotation)`, `scale(zoom)`, `translate(−renderX, −renderY)`.
  - View bounds in `GameRenderer` expand by `1/zoom` plus a 60 px rotation margin.
- [ ] **Step 4:** PASS. `main.ts` aim uses `renderer.screenToWorld` (wired in Task 6; now zoom-aware).
- [ ] **Step 5:** typecheck + test + build → PASS. Visual check: shots land on the cursor while scoped and during the flight zoom.
- [ ] **Step 6:** Commit `feat(render): camera zoom, sniper scope and rotational kick`.

### Task 21: Dynamic crosshair & off-screen indicators

**Files:**
- Create: `src/render/indicators.ts`, `tests/render/indicators.test.ts`
- Modify: `src/render/entityRenderer.ts` (`renderScreenOverlays`), `src/render/gameRenderer.ts`

**Interfaces:**
- Produces:
  - `function crosshairGapPx(spec: WeaponSpec, moving: boolean, recoil01: number, distPx: number): number` — `distPx · tan(rad(baseSpread + (moving ? moveBloom : 0)) / 2) + 6·recoil01`, clamped to `[4, 80]`.
  - `function edgeIndicator(sx: number, sy: number, viewW: number, viewH: number, margin: number): { x: number; y: number; angle: number } | null` — null when on-screen, otherwise clamps the point to the view rect inset by `margin` along the ray from the centre.
  - `GameRenderer` keeps `heardShots: { x: number; y: number; t: number }[]` from non-local `SHOT_FIRED` within 1400 u, shown for 1.5 s.
- [ ] **Step 1: Failing tests:**
  - `crosshairGapPx` is larger when moving; sniper < shotgun at the same state; clamped at both ends.
  - `edgeIndicator` returns null on-screen. A point far to the right yields `x === viewW − margin` and `angle ≈ 0`. A point far top-left lies on the inset rect with `angle ≈ −3π/4` for a square view.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Drawing.**
  - Crosshair ticks are spaced by `crosshairGapPx` using the active gun spec, whether the local player is moving, and anim recoil normalized by kick.
  - Sniper while scoped: a circle reticle with a centre dot and 4 long hairlines.
  - Fists: a dot.
  - Heard shots: amber chevrons via `edgeIndicator` with margin 40, alpha fading.
  - When the local player is outside the storm: a purple chevron toward the safe-zone centre (`storm.nextX/Y`).
- [ ] **Step 6:** typecheck + test + build → PASS. Commit `feat(render): spread-aware crosshair, scope reticle and off-screen indicators`.

### Task 22: Minimap polish

**Files:**
- Modify: `src/render/minimapRenderer.ts`, `tests/render/minimap.test.ts` (create)

**Interfaces:**
- Produces: `MinimapRenderer` gains private zone-change detection; exported `function zoneChanged(prev: { nextX: number; nextY: number; nextR: number } | null, cur: StormState): boolean`.
- [ ] **Step 1: Failing tests:** `zoneChanged(null, s)` → false; the same next circle → false; `nextR` differing by > 1 → true.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Drawing.**
  - Viewer: a dot in its colour plus a 60° facing wedge (radius 10, alpha 0.5) along `aimAngle`.
  - On zone change: 2 expanding white rings around the next circle over 1.2 s.
  - Flight path: `setLineDash([3,3])`.
- [ ] **Step 6:** typecheck + test + build → PASS. Commit `feat(render): minimap facing wedge, zone ping and dashed flight path`.

### Task 23: HUD styling — font, hotbar icons, HP drain, kill-feed icons

**Files:**
- Modify: `package.json` (add `@fontsource/rajdhani`, pinned to the exact installed version), `src/main.ts` (import `@fontsource/rajdhani/600.css` and `700.css`), `src/styles.css`, `src/ui/hud.ts`, `src/render/itemIcons.ts`, `tests/render/hudLogic.test.ts` (create)

**Interfaces:**
- Produces:
  - `export function drawSlotIcon(ctx: CanvasRenderingContext2D, slot: number, inv: PlayerEntity['inventory']): void` in `itemIcons.ts`. It reuses the `drawGunIcon` / `drawBandageIcon` / etc. glyphs centred in a 36×36 box.
  - `export class DrainBar { constructor(rate?: number /* 60 units/s */); set(value: number): void; update(dt: number): void; get trailing(): number; get value(): number }` in `src/ui/hud.ts`. The trailing value holds 0.35 s after a drop, then falls at `rate`, and snaps up immediately on heal.
  - Kill-feed entries gain `weaponId: string`, rendered via a 22×12 inline canvas icon.
- [ ] **Step 1: Failing tests for `DrainBar`:**
  - Set 100 then 60 → `trailing` is 100 at 0.3 s and < 100 after 0.5 s.
  - It reaches 60 and never goes below it.
  - Set 80 after 60 → `trailing === 80` immediately.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Wire.**
  - Hotbar `.slot-icon` gets a `<canvas width=72 height=72>` (2× for crispness), redrawn only when that slot's item id or count changes. Keep a per-slot signature string.
  - HP bar gets a `#hp-drain` white segment whose width is `trailing%`.
  - Kill feed shows `killer [icon] victim`.
  - HUD font: `font-family: 'Rajdhani', system-ui, sans-serif` on `.hud-pill`, `.killfeed` and the summary.
  - Verify `npm run build` emits the font files into `dist/assets` (no CDN URL in `dist/index.html`).
- [ ] **Step 6:** typecheck + test + build → PASS. Commit `feat(hud): bundled display font, vector hotbar icons, HP drain and kill-feed icons`.

### Task 24: Lobby live preview & map thumbnails

**Files:**
- Modify: `src/ui/lobby.ts`, `src/render/minimapRenderer.ts` (extract a `bakeMapThumbnail(map: MapData, size: number, factory?: CanvasFactory): HTMLCanvasElement | OffscreenCanvas` reusing `bakeStaticTerrain`), `src/styles.css`

**Interfaces:**
- Consumes: `drawFighterBody` (Task 9 signature), `generateWorld(seed, mapId)`.
- Produces: `LobbyUI` replaces `renderFighterPreviewSvg` with a `<canvas id="lobby-preview" width=360 height=360>`. It is animated with its own rAF while the lobby is visible (stopped in `hide()`): a fighter walking in place (`walkPhase` advancing at speed01 0.6), slowly rotating aim, in the chosen skin/colour/armor 0.
- [ ] **Step 1:** Implement the preview loop.
  - Start it in `show()`, cancel it in `hide()`. Guard against double-start with an id field.
  - Map cards get a 96×96 thumbnail from `bakeMapThumbnail(generateWorld(1337, id).map, 96)`, baked once per map id and cached in a module `Map`.
- [ ] **Step 2:** typecheck + test + build → PASS. In `npm run dev`:
  - skin/colour changes reflect instantly
  - the preview stops when the match starts (F3 FPS is unaffected)
  - thumbnails match each biome
- [ ] **Step 3:** Commit `feat(lobby): animated fighter preview and real map thumbnails`.

### Task 25: Victory confetti & winner slow-mo

**Files:**
- Create: `src/render/confetti.ts`, `tests/render/confetti.test.ts`
- Modify: `src/render/gameRenderer.ts`

**Interfaces:**
- Produces:
  - `class VictoryCelebration { start(winnerColor: string, isLocalWinner: boolean, now: number): void; timeScale(now: number): number; zoomTarget(now: number): number; get active(): boolean; reset(): void }`
    - `timeScale` is 0.35 for the first 1.2 s after `start`, then eases linearly to 1 by 2.0 s.
    - `zoomTarget` is 1.35 during the slow-mo, then 1.0.
  - Confetti: on start (local winner only), 160 `SHAPE_RECT` particles in the winner colour plus `#facc15`/`#ffffff`, spawned along the top edge in screen space. They live in a separate screen-space `ParticlePool` drawn on `post-fx`, with gravity done as `vy += 260·dt` in a small wrapper.
- [ ] **Step 1: Failing tests:**
  - `timeScale` is 0.35 at +0.5 s, ≈ 0.675 at +1.6 s, and 1 at +2.1 s.
  - `zoomTarget` is 1.35 at +0.5 s and 1 at +2.5 s.
  - `reset` sets `active` false.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Wire.**
  - `MATCH_OVER` event → `start(winner color, winnerId === localId, now)`.
  - While active, render `dt` is multiplied by `timeScale` and the camera follows the winner with `zoomTarget`.
  - `resetForMatch` calls `reset()`.
- [ ] **Step 6:** typecheck + test + build → PASS. Visual check: play a solo match to the end (win, or die and spectate to MATCH_OVER) and confirm slow-mo + zoom; confetti only on a local win.
- [ ] **Step 7:** Commit `feat(render): victory confetti and winner slow-mo`.

### Task 26: Performance verification & docs

**Files:**
- Modify: `docs/09-graphics-and-player-overhaul-plan.md` (status line per phase), `README.md` (status line)
- [ ] **Step 1:** `npm run typecheck && npm test && npm run build` → all PASS. Record the test count.
- [ ] **Step 2: Stress scene.** In `npm run dev`, play a solo match on High with F3 open and record FPS:
  - during the drop (25 parachutes)
  - during a mid-game fight near barrels (detonate 3 barrels in a chain)
  - with the storm closing

  Repeat on Medium. Targets: ≥ 60 FPS High and ≥ 45 FPS Medium (integrated GPU). If either misses, profile with DevTools Performance, fix the hottest render function, and re-measure. Don't lower spec targets.
- [ ] **Step 3: P2P smoke.** `npm run dev`, then host in tab A and join in tab B. Verify:
  - remote players animate smoothly
  - impact sparks appear in both tabs
  - decals/rocks look identical in both tabs (same seed)
  - no console errors
- [ ] **Step 4:** Update the docs status lines ("Implemented — G0–G4") and change the README's "Pre-Implementation Blueprint" status to reflect that the game is implemented.
- [ ] **Step 5:** Commit `docs: mark graphics overhaul G0–G4 implemented`.

---

## Spec Coverage Check

| Spec item | Task |
| :--- | :--- |
| G0.1 particle pool · G0.2 trail sprites · G0.3 chunk cache · G0.4 pipeline · G0.5 quality + auto-drop · G0.6 F3 overlay | 2 · 3 · 4 · 5/6 · 1 · 5/6 |
| G1.1 anim state · G1.2 walk/idle/lean/dash/dust/landing · G1.3 weapons/poses/recoil/flash/casings/reload/heal · G1.4 pip/halo/plates/skins/name/crown · G1.5 hit/armor/death/tombstone/vignette | 7 · 9 · 8/9 · 10 · 11 |
| G2 impacts · trails · explosions/scorch · damage numbers · planks · smoke · hit-stop · kill pop | 12/13 · 13 · 14 · 14 · 13 · 14 · 14 · 14 |
| G3 decals · POI floors · wall height/soft shadows · rocks · bushes · trees · water · storm · ambient · grading · dusk | 15 · 15 · 15 · 15 · 16 · 16 · 17 · 18 · 19 · 19 · 19 |
| G4 zoom · rot shake · crosshair · off-screen · minimap · HUD font/icons/drain/killfeed · lobby preview/thumbs · victory | 20 · 20 · 21 · 21 · 22 · 23 · 24 · 25 |
| Verification (perf, P2P, screenshots) | 26 |
