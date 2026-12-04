# 10 — Feature Roadmap (New Functionality)

> **Parent Index:** [README.md](../README.md) | **Prev:** [09-graphics-and-player-overhaul-plan.md](09-graphics-and-player-overhaul-plan.md)

## 0. What the game already has

Solo vs. 24 bots · Trystero P2P host/join with bot backfill · 4 maps (River, Desert, Plantation, Islands) · flight path + parachute · 5-phase storm · 5 guns + fists, frag/smoke, bandage/medkit, energy drink/painkiller, 3 vest levels, boost regen · crates, explosive barrels, bushes, water/swimming, bridges · vision range per weapon · 6 fighter skins + 8 colours · 6-state bot FSM · kill feed, minimap, spectator, end-screen · `localStorage` profile + lifetime stats · procedural audio.

The list below is what's **missing**, grouped by theme and tagged by value vs. effort.
Legend: **Value** H/M/L · **Effort** S (≤1 day) / M (2–4 days) / L (1+ week) · `sim` = touches the deterministic simulation (needs tests and P2P checks).

---

## A. Core gameplay depth

| # | Feature | Value | Effort | Notes |
| :- | :--- | :-: | :-: | :--- |
| A1 | **Weapon rarities / tiers** (common → legendary) with damage/spread/mag scaling | H | M | `sim`. Reuses the existing rarity ring colours in the palette. Big loot-excitement boost. |
| A2 | **Attachments** (scope = +vision, extended mag, suppressor = no minimap ping, grip = less spread) | H | M | `sim`. Pairs naturally with the existing vision-range system. |
| A3 | **More weapons**: DMR, LMG, revolver, crossbow (silent), melee (katana/bat with lunge) | M | M | `sim` + new icons. |
| A4 | **New throwables**: molotov (area denial fire), flashbang (white-out screen), stun mine | M | M | `sim`. Molotov fire also burns bushes. |
| A5 | **Backpack levels** raising ammo/med caps | M | S | `sim`. Simple and adds loot goals. |
| A6 | **Airdrops / supply crates** mid-match with high-tier loot and a visible smoke beacon | H | M | `sim`. Creates hot-spots and late-game fights. |
| A7 | **Vehicles** (buggy / boat on Islands) | M | L | `sim`. Large: collision, seats, netcode. Do after the core is stable. |
| A8 | **Destructible walls / doors** and enterable buildings with roofs that fade when inside | H | L | `sim` + render. Major map-depth win. |
| A9 | **Ping / marker system** (mark enemy, loot, location) | H for squads | S | Needed before Duos/Squads. |
| A10 | **Footstep & gunfire minimap reveal** (red pulses for loud shots nearby) | M | S | Render-side using existing events. |

## B. Modes

| # | Feature | Value | Effort | Notes |
| :- | :--- | :-: | :-: | :--- |
| B1 | **Duos / Squads** with down-but-not-out, revive, team colours, shared minimap | H | L | `sim`. The biggest single feature; listed as deferred in doc 00. Requires A9. |
| B2 | **Practice / Training range** (static targets, all weapons, DPS readout) | M | S | Reuses the engine with a fixed map. Great for onboarding. |
| B3 | **Quick modes**: Team Deathmatch with respawns, Last-Man-Standing in a small arena, Gun Game | M | M | Mode flag in `engine.ts`. Short 2-min loops. |
| B4 | **Custom rooms** (host sets bot count/difficulty, storm speed, loot multiplier, map) | H | S | Mostly lobby UI + passing config into `generateWorld`/engine. |
| B5 | **Daily challenge seed** (same map + spawn for everyone each day, local leaderboard) | M | S | Seeded RNG already exists. |
| B6 | **Bot difficulty levels** (Easy / Normal / Hard: aim error, reaction time, aggression) | H | S | `sim`. Tweak parameters in `bots.ts`. |

## C. Progression & retention (all local, no backend)

| # | Feature | Value | Effort | Notes |
| :- | :--- | :-: | :-: | :--- |
| C1 | **XP & levels** from kills, placement, damage, survival time | H | S | Extend the `storage.ts` schema (bump to v2 with a migration). |
| C2 | **Unlockable cosmetics**: skins, colours, parachute patterns, dash trails, kill effects, gun wraps | H | M | Ties to C1 and the doc 09 G1 skin work. |
| C3 | **Challenges / quests** (daily: "5 kills with SMG", "top 5 on Desert") | M | M | Event-driven counters over the existing `SimEvent`s. |
| C4 | **Detailed stats page**: per-weapon kills/accuracy, avg placement, per-map win rate, match history (last 20) | M | S | Already partially tracked; just store more. |
| C5 | **Achievements** with toasts | M | S | |
| C6 | **Export / import profile** (JSON or code), since localStorage is per-browser | M | S | |

## D. Multiplayer & social

| # | Feature | Value | Effort | Notes |
| :- | :--- | :-: | :-: | :--- |
| D1 | **Lobby chat + quick emotes / in-match emote wheel** | M | S | Small Trystero action. |
| D2 | **Host migration** when the host leaves (promote the lowest-latency peer, resume from last snapshot) | H | L | Addresses the main P2P risk in doc 00 §5. |
| D3 | **Web Worker sim loop on the host** so a backgrounded tab doesn't freeze peers | H | M | Listed as a mitigation in doc 00; not yet implemented. |
| D4 | **Ready-up, kick, room password, max-players setting** | M | S | |
| D5 | **Connection quality UI** (ping per peer, packet loss indicator, TURN URL setting) | M | S | |
| D6 | **Spectate-only join** for full / in-progress rooms | L | M | |
| D7 | **Kill-cam / death recap** (who shot you, damage breakdown, last 3 s replay from the snapshot buffer) | H | M | The interpolator already buffers snapshots. |
| D8 | **Match replay export** (input log + seed → deterministic replay file) | M | M | Deterministic sim makes this cheap. |

## E. UX, accessibility & platform

| # | Feature | Value | Effort | Notes |
| :- | :--- | :-: | :-: | :--- |
| E1 | **Settings menu**: volume sliders (master/SFX), graphics quality, key rebinding, crosshair style, show FPS | H | S | Needed by doc 09 G0 anyway. |
| E2 | **Mobile / touch controls** (twin virtual sticks, auto-fire, tap hotbar) | H | M | Large audience for `.io` games. |
| E3 | **Gamepad support** (Gamepad API, right-stick aim) | M | S | |
| E4 | **Colour-blind modes** (rarity/team palettes) + reduced screen-shake + reduced flashing | M | S | |
| E5 | **Interactive tutorial** (first launch: move, shoot, loot, storm) | M | M | Builds on B2 Training range. |
| E6 | **Pause menu in Solo** (true pause, since local sim) | M | S | |
| E7 | **PWA**: installable, offline Solo play, app icon | M | S | Vite PWA plugin; fits the zero-server pillar. |
| E8 | **Procedural music** (lobby loop + intensity layers as the storm closes) | M | M | Extends `synthAudio.ts`; stays asset-free. |
| E9 | **Localization scaffold** (string table) | L | S | |

## F. Content

| # | Feature | Value | Effort | Notes |
| :- | :--- | :-: | :-: | :--- |
| F1 | **New biomes**: Snow (footprint trails, frozen lakes you can walk on), Urban (dense buildings), Volcanic (lava hazards) | M | M each | Map generator already supports biome palettes. |
| F2 | **Named POI variety**: military base (high loot, high risk), farm, harbor, with per-POI loot tables | M | M | |
| F3 | **Dynamic map events**: bridge collapse, red-zone bombardment area, roaming loot drone | M | M | `sim`. |
| F4 | **Seasonal / event themes** (Halloween, winter palettes and cosmetics) | L | S | Palette swaps. |

## G. Tech & quality

| # | Feature | Value | Effort | Notes |
| :- | :--- | :-: | :-: | :--- |
| G1 | **CI** (GitHub Actions: typecheck, vitest, build) + auto-deploy to GitHub/Cloudflare Pages | H | S | Phase 5 of doc 00 calls for deployment. |
| G2 | **Sim determinism test** (same seed + inputs → identical hash after N ticks) | H | S | Protects P2P and replays (D8). |
| G3 | **Bot-only headless simulation benchmark** (100 matches → avg length, weapon kill share) for balance tuning | M | S | |
| G4 | **Error reporting** to the console overlay + "copy debug info" button for P2P issues | L | S | |

---

## Recommended release slices

**v1.1 — "Feel & Control" (≈1–2 weeks)**
E1 Settings · B6 Bot difficulty · B4 Custom rooms · C1 XP/levels · C4 Stats page · E6 Pause · G1 CI/deploy · G2 Determinism test · *(plus doc 09 G0 + G1)*

**v1.2 — "Loot & Depth" (≈2–3 weeks)**
A1 Rarities · A2 Attachments · A5 Backpacks · A6 Airdrops · A4 Molotov/Flash · D7 Kill-cam · C2 Cosmetic unlocks · E2 Mobile controls

**v1.3 — "Together" (≈3–4 weeks)**
A9 Pings · B1 Duos/Squads · D1 Chat/emotes · D3 Worker host loop · D2 Host migration · D4 Room controls

**v2.0 — "World"**
A8 Buildings/destructible walls · A7 Vehicles · F1 New biomes · F3 Map events · E8 Procedural music · B3 Quick modes

## Guardrails for every feature
- `src/sim/` stays DOM-free and deterministic. Every `sim` feature ships with Vitest coverage in `tests/sim.test.ts` and a 2-tab P2P smoke test.
- New canonical numbers go into `src/sim/constants.ts` and are reflected in the README constants table.
- `localStorage` schema changes bump the version key and include a migration in `storage.ts`.
- No external asset downloads (keeps the instant-load pillar). Fonts, if added, are bundled locally.
