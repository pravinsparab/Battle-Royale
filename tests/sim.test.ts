import { describe, expect, it } from 'vitest';
import { FIXED_DT, WEAPON_SPECS, getVisionRange, getVisionTiles, MATCH_CONTENDERS, PLAYER_RADIUS, TILE_SIZE, VEST_SPECS, WORLD_SIZE } from '../src/sim/constants';
import { tryPickupLoot } from '../src/sim/loot';
import type { LootDrop } from '../src/sim/types';
import { SimulationEngine } from '../src/sim/engine';
import { generateWorld } from '../src/sim/mapGen';
import { SeededRng } from '../src/sim/rng';
import { createInitialStorm, isOutsideStorm, stepStorm } from '../src/sim/storm';
import type { PlayerInput, SimEvent } from '../src/sim/types';
import { isPointInWater } from '../src/sim/water';

function idleInput(seq: number, overrides: Partial<PlayerInput> = {}): PlayerInput {
  return {
    seq,
    moveX: 0,
    moveY: 0,
    aimAngle: 0,
    fire: false,
    dash: false,
    reload: false,
    interact: false,
    jump: false,
    selectSlot: null,
    ...overrides,
  };
}

describe('Minimalist Battle Royale Simulation', () => {
  it('generates identical world layouts from the same seed', () => {
    const a = generateWorld(123456);
    const b = generateWorld(123456);
    expect(a.map.pois).toEqual(b.map.pois);
    expect(a.map.walls).toEqual(b.map.walls);
    expect(a.crates.length).toBe(b.crates.length);
    expect(a.barrels.length).toBe(b.barrels.length);
    expect(a.map.pois).toHaveLength(5);
  });

  it('spawns 25 contenders with bots backfilling remaining slots', () => {
    const engine = new SimulationEngine(42, [{ id: 'h1', name: 'Hero', color: '#3b82f6' }]);
    expect(engine.world.players).toHaveLength(MATCH_CONTENDERS);
    expect(engine.world.aliveCount).toBe(MATCH_CONTENDERS);
    expect(engine.world.players.filter((p) => !p.isBot)).toHaveLength(1);
    expect(engine.world.players.filter((p) => p.isBot)).toHaveLength(24);
  });

  it('handles flight-path jump, parachute descent, movement, and tactical dash', () => {
    const engine = new SimulationEngine(99, [{ id: 'h1', name: 'Hero', color: '#3b82f6' }], 2);
    const human = engine.world.players[0];
    const inputs = new Map<string, PlayerInput>();

    // Advance 1.0s past minimum jump window (0.8s)
    for (let i = 1; i <= 20; i++) {
      inputs.set('h1', idleInput(i));
      engine.step(inputs, FIXED_DT);
    }
    expect(human.inPlane).toBe(true);

    // Jump from plane
    inputs.set('h1', idleInput(21, { jump: true }));
    engine.step(inputs, FIXED_DT);
    expect(human.inPlane).toBe(false);
    expect(human.isParachuting).toBe(true);

    // Finish 1.6s parachute descent
    for (let i = 22; i <= 60; i++) {
      inputs.set('h1', idleInput(i));
      engine.step(inputs, FIXED_DT);
    }
    expect(human.isParachuting).toBe(false);

    // Dash along +X
    const beforeDashX = human.x;
    inputs.set('h1', idleInput(61, { moveX: 1, dash: true }));
    engine.step(inputs, FIXED_DT);
    expect(human.dashCooldown).toBeGreaterThan(3.0);
    expect(human.x).toBeGreaterThan(beforeDashX + 20);
    expect(human.x).toBeGreaterThanOrEqual(PLAYER_RADIUS);
    expect(human.x).toBeLessThanOrEqual(WORLD_SIZE - PLAYER_RADIUS);
  });

  it('shrinks storm phases cleanly and keeps next zone inside current zone', () => {
    const rng = new SeededRng(777);
    const storm = createInitialStorm(rng);
    expect(storm.phase).toBe(1);
    expect(storm.subState).toBe('WAIT');

    // Step past Phase 1 wait (25s) into SHRINK
    for (let i = 0; i < 520; i++) {
      stepStorm(storm, FIXED_DT, rng);
    }
    expect(storm.subState).toBe('SHRINK');

    // Step through Phase 1 shrink (30s) into Phase 2
    for (let i = 0; i < 650; i++) {
      stepStorm(storm, FIXED_DT, rng);
    }
    expect(storm.phase).toBe(2);
    expect(storm.activeR).toBe(1100);

    const centerDist = Math.hypot(storm.nextX - storm.activeX, storm.nextY - storm.activeY);
    expect(centerDist + storm.nextR).toBeLessThanOrEqual(storm.activeR + 0.01);
    expect(isOutsideStorm(0, 0, storm)).toBe(true);
  });

  it('runs a full 25-bot Battle Royale match to completion without NaN or crashes', () => {
    const engine = new SimulationEngine(2026, [], 25);
    const emptyInputs = new Map<string, PlayerInput>();

    // Simulate up to 240 seconds (4800 ticks at 20 Hz)
    for (let tick = 0; tick < 4800; tick++) {
      engine.step(emptyInputs, FIXED_DT);
      if (engine.world.phase === 'MATCH_OVER') break;
    }

    expect(engine.world.phase).toBe('MATCH_OVER');
    expect(engine.world.aliveCount).toBeLessThanOrEqual(1);
    for (const p of engine.world.players) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });

  it('scales player sight range by equipped weapon (3 tiles fists to 21 tiles sniper)', () => {
    const fistsInv = { activeSlot: 2, guns: [null, null] };
    expect(getVisionTiles(fistsInv)).toBe(3);
    expect(getVisionRange(fistsInv)).toBe(3 * TILE_SIZE);

    const sniperInv = { activeSlot: 0, guns: [{ id: 'sniper' as const }, null] };
    expect(getVisionTiles(sniperInv)).toBe(21);
    expect(getVisionRange(sniperInv)).toBe(21 * TILE_SIZE);

    const arInv = { activeSlot: 1, guns: [null, { id: 'ar' as const }] };
    expect(getVisionTiles(arInv)).toBe(11);
    expect(getVisionRange(arInv)).toBe(11 * TILE_SIZE);
  });

  it('equips Lv.1/2/3 vests with tiered protection and regenerates HP over time from boosters', () => {
    const engine = new SimulationEngine(555, [{ id: 'h1', name: 'Hero', color: '#3b82f6' }], 2);
    const hero = engine.world.players[0];
    hero.inPlane = false;
    hero.isParachuting = false;
    hero.hp = 60;

    const v1: LootDrop = { id: 'v1', x: hero.x, y: hero.y, kind: 'armor', armorLevel: 1, armorAmount: VEST_SPECS[1].maxArmor, amount: 1 };
    const v3: LootDrop = { id: 'v3', x: hero.x, y: hero.y, kind: 'armor', armorLevel: 3, armorAmount: VEST_SPECS[3].maxArmor, amount: 1 };
    const v2: LootDrop = { id: 'v2', x: hero.x, y: hero.y, kind: 'armor', armorLevel: 2, armorAmount: VEST_SPECS[2].maxArmor, amount: 1 };
    const b1: LootDrop = { id: 'b1', x: hero.x, y: hero.y, kind: 'booster', boosterId: 'painkiller', amount: 1 };

    const drops1 = [v1];
    tryPickupLoot(hero, drops1, false);
    expect(hero.armorLevel).toBe(1);
    expect(hero.armor).toBe(VEST_SPECS[1].maxArmor);

    const drops2 = [v3, b1];
    tryPickupLoot(hero, drops2, false);
    expect(hero.armorLevel).toBe(3);
    expect(hero.armor).toBe(VEST_SPECS[3].maxArmor);
    expect(hero.inventory.painkillers).toBe(1);

    // Lv.2 vest should remain unpicked because player already has intact Lv.3 vest
    const drops3 = [v2];
    tryPickupLoot(hero, drops3, false);
    expect(drops3.some((d) => d.id === 'v2')).toBe(true);

    // Drink painkiller (slot 7) and verify boost & HP regeneration over time
    const inputs = new Map<string, PlayerInput>();
    inputs.set('h1', idleInput(1, { selectSlot: 7 }));
    engine.step(inputs, FIXED_DT);

    // Step 2.2s to complete 2.0s painkiller consume + start regenerating HP
    for (let i = 2; i <= 45; i++) {
      inputs.set('h1', idleInput(i));
      engine.step(inputs, FIXED_DT);
    }
    expect(hero.boost).toBeGreaterThan(50);
    expect(hero.hp).toBeGreaterThan(60);

    // Step another 4s -> HP keeps regenerating from boost
    const hpAfterDrink = hero.hp;
    for (let i = 46; i <= 125; i++) {
      inputs.set('h1', idleInput(i));
      engine.step(inputs, FIXED_DT);
    }
    expect(hero.hp).toBeGreaterThan(hpAfterDrink);
  });

  it('generates all 4 biomes with rivers, bridges, dense plantation bushes, and islands', () => {
    const river = generateWorld(101, 'river');
    expect(river.map.bridges.length).toBe(3);
    expect(river.map.waterZones.length).toBeGreaterThanOrEqual(4);

    const desert = generateWorld(102, 'desert');
    expect(desert.map.waterZones.length).toBe(2);
    expect(desert.map.bushes.length).toBeLessThan(river.map.bushes.length);

    const plantation = generateWorld(103, 'plantation');
    expect(plantation.map.bridges.length).toBe(2);
    expect(plantation.map.bushes.length).toBeGreaterThanOrEqual(80);

    const islands = generateWorld(104, 'islands');
    expect(islands.map.baseTerrain).toBe('water');
    expect(islands.map.landZones.length).toBe(7);
    expect(islands.map.bridges.length).toBe(6);
    expect(isPointInWater(150, 150, islands.map)).toBe(true);
    expect(isPointInWater(1600, 1600, islands.map)).toBe(false);
  });

  it('locks weapons and slows speed in water, while restoring full firing on bridges', () => {
    const engine = new SimulationEngine(303, [{ id: 'h1', name: 'Hero', color: '#3b82f6' }], 2, 'river');
    const hero = engine.world.players[0];
    hero.inPlane = false;
    hero.isParachuting = false;
    hero.inventory.guns[0] = { id: 'pistol', ammoInMag: 12 };
    hero.inventory.activeSlot = 0;

    // Place hero on middle of vertical Bridge 0 and aim South along the deck -> can fire!
    const bridge = engine.world.map.bridges[0];
    hero.x = bridge.x + bridge.w / 2;
    hero.y = bridge.y + bridge.h / 2;
    const inputs = new Map<string, PlayerInput>();
    inputs.set('h1', idleInput(1, { fire: true, aimAngle: Math.PI / 2 }));
    engine.step(inputs, FIXED_DT);
    expect(hero.inWater).toBe(false);
    expect(engine.world.projectiles.length).toBe(1);

    // Move hero into open river water off the bridge -> cannot fire or dash!
    hero.x = bridge.x - 140;
    hero.y = bridge.y + bridge.h / 2;
    hero.fireCooldown = 0;
    const beforeProjCount = engine.world.projectiles.length;
    inputs.set('h1', idleInput(2, { fire: true, dash: true, moveX: 1 }));
    engine.step(inputs, FIXED_DT);
    expect(hero.inWater).toBe(true);
    expect(engine.world.projectiles.length).toBe(beforeProjCount);
    expect(hero.dashTimer).toBe(0);
    expect(Math.abs(hero.vx)).toBeLessThan(200);
  });

  it('completes a 25-bot match on the Archipelago Islands map with dry-land final storm', () => {
    const engine = new SimulationEngine(909, [], 25, 'islands');
    const emptyInputs = new Map<string, PlayerInput>();

    for (let tick = 0; tick < 4800; tick++) {
      engine.step(emptyInputs, FIXED_DT);
      if (engine.world.phase === 'MATCH_OVER') break;
    }

    expect(engine.world.phase).toBe('MATCH_OVER');
    expect(isPointInWater(engine.world.storm.nextX, engine.world.storm.nextY, engine.world.map)).toBe(false);
  });
  const setupWallShooter = (seed: number) => {
    const engine = new SimulationEngine(seed, [{ id: 'h1', name: 'Hero', color: '#3b82f6' }]);
    const hero = engine.world.players[0];
    hero.inPlane = false;
    hero.isParachuting = false;
    hero.inventory.guns[0] = { id: 'pistol', ammoInMag: 12 };
    hero.inventory.activeSlot = 0;
    const wall = engine.world.map.walls.find(
      (w) => w.kind === 'wall' && w.h >= 20 && w.x > 200 && w.y > 200 && !isPointInWater(w.x - 60, w.y + w.h / 2, engine.world.map),
    )!;
    expect(wall).toBeDefined();
    engine.world.phase = 'ACTIVE';
    engine.world.crates.length = 0;
    engine.world.barrels.length = 0;
    hero.x = wall.x - 60;
    hero.y = wall.y + wall.h / 2;
    return { engine, wall };
  };

  it('emits PROJECTILE_IMPACT at the wall face', () => {
    const { engine, wall } = setupWallShooter(42);
    const inputs = new Map<string, PlayerInput>();
    let impact: Extract<SimEvent, { type: 'PROJECTILE_IMPACT' }> | undefined;
    for (let i = 1; i <= 60 && !impact; i++) {
      inputs.set('h1', idleInput(i, { fire: true, aimAngle: 0 }));
      engine.step(inputs, FIXED_DT);
      for (const e of engine.world.events) {
        if (e.type === 'PROJECTILE_IMPACT' && Math.abs(e.y - (wall.y + wall.h / 2)) < 1) impact = e;
      }
    }
    expect(impact).toBeDefined();
    expect(['stone', 'metal']).toContain(impact!.material);
    const r = WEAPON_SPECS.pistol.bulletRadius + 1;
    expect(impact!.x).toBeGreaterThanOrEqual(wall.x - r - 6);
    expect(impact!.x).toBeLessThanOrEqual(wall.x + wall.w + r);
    expect(impact!.y).toBeGreaterThanOrEqual(wall.y - r);
    expect(impact!.y).toBeLessThanOrEqual(wall.y + wall.h + r);
  });

  it('same seed and inputs produce identical event streams', () => {
    const run = () => {
      const { engine } = setupWallShooter(42);
      const all: SimEvent[] = [];
      const inputs = new Map<string, PlayerInput>();
      for (let i = 1; i <= 200; i++) {
        inputs.set('h1', idleInput(i, { fire: true, aimAngle: 0 }));
        engine.step(inputs, FIXED_DT);
        all.push(...engine.world.events);
      }
      return all;
    };
    const a = run();
    expect(a.some((e) => e.type === 'SHOT_FIRED')).toBe(true);
    expect(a.some((e) => e.type === 'PROJECTILE_IMPACT')).toBe(true);
    expect(JSON.stringify(a)).toBe(JSON.stringify(run()));
  });
});
