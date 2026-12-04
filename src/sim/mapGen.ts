import {
  BARREL_HP,
  BARREL_RADIUS,
  CRATE_HP,
  FLIGHT_DURATION,
  WORLD_SIZE,
  type MapId,
} from './constants';
import { SeededRng } from './rng';
import type {
  BarrelProp,
  BridgeRect,
  BushCircle,
  CrateProp,
  FlightPath,
  LandZone,
  MapData,
  PoiLabel,
  RockCircle,
  WallRect,
  WaterZone,
} from './types';
import { isPointInBridge, isPointInWaterFromParts } from './water';

export interface GeneratedWorldProps {
  map: MapData;
  crates: CrateProp[];
  barrels: BarrelProp[];
}

export function generateWorld(seed: number, mapId: MapId = 'river'): GeneratedWorldProps {
  const rng = new SeededRng(seed);
  const walls: WallRect[] = [];
  const rocks: RockCircle[] = [];
  const bushes: BushCircle[] = [];
  const crates: CrateProp[] = [];
  const barrels: BarrelProp[] = [];
  const pois: PoiLabel[] = [];
  const landZones: LandZone[] = [];
  const waterZones: WaterZone[] = [];
  const bridges: BridgeRect[] = [];
  const baseTerrain: 'land' | 'water' = mapId === 'islands' ? 'water' : 'land';

  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}_${idSeq++}`;

  const inWater = (x: number, y: number) =>
    isPointInWaterFromParts(x, y, baseTerrain, landZones, waterZones, bridges);

  const addBridge = (cx: number, cy: number, length: number, width: number, horizontal: boolean) => {
    const w = horizontal ? length : width;
    const h = horizontal ? width : length;
    const x = cx - w / 2;
    const y = cy - h / 2;
    bridges.push({ id: nextId('bridge'), x, y, w, h, horizontal });

    // Protective 12u side railings along long edges (open entry/exit ends)
    const railThickness = 12;
    if (horizontal) {
      walls.push({ id: nextId('rail'), x, y, w, h: railThickness, kind: 'wall', color: '#78350f' });
      walls.push({ id: nextId('rail'), x, y: y + h - railThickness, w, h: railThickness, kind: 'wall', color: '#78350f' });
    } else {
      walls.push({ id: nextId('rail'), x, y, w: railThickness, h, kind: 'wall', color: '#78350f' });
      walls.push({ id: nextId('rail'), x: x + w - railThickness, y, w: railThickness, h, kind: 'wall', color: '#78350f' });
    }
  };

  // 1. Build biome water bodies, islands, and bridges FIRST so props respect water/bridge clearance
  if (mapId === 'river') {
    const midY = 1600 + rng.range(-110, 110);
    const wave = rng.range(130, 210) * (rng.next() > 0.5 ? 1 : -1);
    const riverR = 92;
    const pts = [
      { x: 0, y: midY - wave * 0.4 },
      { x: 800, y: midY + wave },
      { x: 1600, y: midY },
      { x: 2400, y: midY - wave },
      { x: 3200, y: midY + wave * 0.4 },
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      waterZones.push({
        id: nextId('river'),
        shape: 'capsule',
        x: pts[i].x,
        y: pts[i].y,
        x2: pts[i + 1].x,
        y2: pts[i + 1].y,
        r: riverR,
      });
    }
    // 2 side ponds
    waterZones.push({ id: nextId('pond'), shape: 'circle', x: 1600 + rng.range(-250, 250), y: 420, r: 125 });
    waterZones.push({ id: nextId('pond'), shape: 'circle', x: 1600 + rng.range(-250, 250), y: 2780, r: 125 });

    // 3 bridges across the river (at x = 600, 1600, 2600)
    const yAt = (tx: number) => {
      for (let i = 0; i < pts.length - 1; i++) {
        if (tx >= pts[i].x && tx <= pts[i + 1].x) {
          const t = (tx - pts[i].x) / (pts[i + 1].x - pts[i].x);
          return pts[i].y + (pts[i + 1].y - pts[i].y) * t;
        }
      }
      return midY;
    };
    addBridge(620, yAt(620), 270, 120, false);
    addBridge(1600, yAt(1600), 250, 120, false);
    addBridge(2580, yAt(2580), 270, 120, false);
  } else if (mapId === 'desert') {
    // 2 oasis pools
    waterZones.push({ id: nextId('oasis'), shape: 'circle', x: 1180 + rng.range(-100, 100), y: 1280 + rng.range(-100, 100), r: 115 });
    waterZones.push({ id: nextId('oasis'), shape: 'circle', x: 2020 + rng.range(-100, 100), y: 1920 + rng.range(-100, 100), r: 125 });
  } else if (mapId === 'plantation') {
    // Narrow central creek + 2 bridges
    const cy = 1600 + rng.range(-90, 90);
    waterZones.push({ id: nextId('creek'), shape: 'capsule', x: 0, y: cy + 80, x2: 1600, y2: cy - 60, r: 62 });
    waterZones.push({ id: nextId('creek'), shape: 'capsule', x: 1600, y: cy - 60, x2: 3200, y2: cy + 80, r: 62 });
    addBridge(920, cy + 15, 210, 120, false);
    addBridge(2280, cy + 15, 210, 120, false);
  } else if (mapId === 'islands') {
    // 5 main islands + 2 corner stepping islets connected by 6 bridges
    landZones.push({ id: nextId('isl'), shape: 'circle', x: 1600, y: 1600, r: 380 }); // Central Citadel
    landZones.push({ id: nextId('isl'), shape: 'circle', x: 1600, y: 600, r: 440 });  // North Island
    landZones.push({ id: nextId('isl'), shape: 'circle', x: 1600, y: 2600, r: 440 }); // South Island
    landZones.push({ id: nextId('isl'), shape: 'circle', x: 600, y: 1600, r: 440 });  // West Island
    landZones.push({ id: nextId('isl'), shape: 'circle', x: 2600, y: 1600, r: 440 }); // East Island
    // 2 corner islets linking North-West and South-East
    landZones.push({ id: nextId('isl'), shape: 'circle', x: 600, y: 600, r: 220 });
    landZones.push({ id: nextId('isl'), shape: 'circle', x: 2600, y: 2600, r: 220 });

    // 4 radial bridges + 2 outer corner bridges = 6 bridges
    addBridge(1600, 1110, 260, 120, false); // Center <-> North
    addBridge(1600, 2090, 260, 120, false); // Center <-> South
    addBridge(1110, 1600, 260, 120, true);  // Center <-> West
    addBridge(2090, 1600, 260, 120, true);  // Center <-> East
    addBridge(1020, 600, 380, 116, true);   // NW Islet <-> North
    addBridge(2180, 2600, 380, 116, true);  // SE Islet <-> South
  }

  const canPlaceRect = (x: number, y: number, w: number, h: number, clearance = 48): boolean => {
    if (x < 120 || y < 120 || x + w > WORLD_SIZE - 120 || y + h > WORLD_SIZE - 120) return false;
    // Ensure all 4 corners + center are on dry non-bridge land
    const pts = [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h],
      [x + w / 2, y + h / 2],
    ];
    for (const [px, py] of pts) {
      if (inWater(px, py) || isPointInBridge(px, py, bridges)) return false;
    }
    for (const wall of walls) {
      if (
        x < wall.x + wall.w + clearance &&
        x + w + clearance > wall.x &&
        y < wall.y + wall.h + clearance &&
        y + h + clearance > wall.y
      ) {
        return false;
      }
    }
    return true;
  };

  const canPlaceCircle = (cx: number, cy: number, r: number, clearance = 36, allowBridge = false): boolean => {
    if (cx - r < 120 || cy - r < 120 || cx + r > WORLD_SIZE - 120 || cy + r > WORLD_SIZE - 120) {
      return false;
    }
    if (inWater(cx, cy) || inWater(cx - r, cy) || inWater(cx + r, cy) || inWater(cx, cy - r) || inWater(cx, cy + r)) {
      return false;
    }
    if (!allowBridge && isPointInBridge(cx, cy, bridges)) return false;

    for (const wall of walls) {
      const closestX = Math.max(wall.x, Math.min(cx, wall.x + wall.w));
      const closestY = Math.max(wall.y, Math.min(cy, wall.y + wall.h));
      const dx = cx - closestX;
      const dy = cy - closestY;
      if (dx * dx + dy * dy < (r + clearance) * (r + clearance)) return false;
    }
    for (const rock of rocks) {
      const dx = cx - rock.x;
      const dy = cy - rock.y;
      if (dx * dx + dy * dy < (r + rock.r + clearance) ** 2) return false;
    }
    for (const crate of crates) {
      const half = crate.size / 2;
      const closestX = Math.max(crate.x - half, Math.min(cx, crate.x + half));
      const closestY = Math.max(crate.y - half, Math.min(cy, crate.y + half));
      const dx = cx - closestX;
      const dy = cy - closestY;
      if (dx * dx + dy * dy < (r + 18) ** 2) return false;
    }
    for (const barrel of barrels) {
      const dx = cx - barrel.x;
      const dy = cy - barrel.y;
      if (dx * dx + dy * dy < (r + barrel.r + 18) ** 2) return false;
    }
    return true;
  };

  const addCrate = (cx: number, cy: number, poiBias?: string) => {
    const size = 38;
    const half = size / 2;
    if (!canPlaceRect(cx - half, cy - half, size, size, 12)) return;
    if (!canPlaceCircle(cx, cy, half + 6, 8)) return;
    crates.push({ id: nextId('crate'), x: cx, y: cy, size, hp: CRATE_HP, maxHp: CRATE_HP, hitFlash: 0, poiBias });
  };

  const addBarrel = (cx: number, cy: number) => {
    if (!canPlaceCircle(cx, cy, BARREL_RADIUS, 16)) return;
    barrels.push({
      id: nextId('barrel'),
      x: cx,
      y: cy,
      r: BARREL_RADIUS,
      hp: BARREL_HP,
      maxHp: BARREL_HP,
      detonateTimer: 0,
      hitFlash: 0,
      triggeredById: null,
    });
  };

  // 2. Choose POI anchors tailored to the map's dry landmasses
  const poiAnchors = getPoiAnchors(mapId, rng);

  // Central POI (Citadel / Oasis Fort)
  const cit = poiAnchors.citadel;
  pois.push({ name: mapId === 'desert' ? 'Sun Citadel' : 'Central Citadel', x: cit.x, y: cit.y });
  for (const off of [
    { dx: -170, dy: -170 },
    { dx: 70, dy: -170 },
    { dx: -170, dy: 70 },
    { dx: 70, dy: 70 },
  ]) {
    const bx = cit.x + off.dx;
    const by = cit.y + off.dy;
    if (canPlaceRect(bx, by, 100, 24, 18)) walls.push({ id: nextId('wall'), x: bx, y: by, w: 100, h: 24, kind: 'wall' });
    if (canPlaceRect(bx, by + 24, 24, 76, 18)) walls.push({ id: nextId('wall'), x: bx, y: by + 24, w: 24, h: 76, kind: 'wall' });
  }
  for (let i = 0; i < 9; i++) addCrate(cit.x + rng.range(-150, 150), cit.y + rng.range(-150, 150), 'citadel');
  for (let i = 0; i < 4; i++) addBarrel(cit.x + rng.range(-190, 190), cit.y + rng.range(-190, 190));

  // Cargo Yard
  const cargo = poiAnchors.cargo;
  pois.push({ name: mapId === 'desert' ? 'Scrap Dunes' : 'Cargo Yard', x: cargo.x, y: cargo.y });
  const containerColors = mapId === 'desert'
    ? ['#b45309', '#92400e', '#78350f', '#a16207']
    : ['#991b1b', '#1e40af', '#065f46', '#92400e'];
  for (let row = -1; row <= 1; row++) {
    for (let col = -1; col <= 1; col += 2) {
      const wx = cargo.x + col * 115 - 65;
      const wy = cargo.y + row * 120 - 24;
      if (canPlaceRect(wx, wy, 130, 48, 30)) {
        walls.push({ id: nextId('cont'), x: wx, y: wy, w: 130, h: 48, kind: 'container', color: rng.pick(containerColors) });
      }
    }
  }
  for (let i = 0; i < 7; i++) addCrate(cargo.x + rng.range(-170, 170), cargo.y + rng.range(-170, 170), 'cargo');
  for (let i = 0; i < 4; i++) addBarrel(cargo.x + rng.range(-160, 160), cargo.y + rng.range(-160, 160));

  // Twin Bunkers
  const bunker = poiAnchors.bunker;
  pois.push({ name: mapId === 'desert' ? 'Sandstone Fort' : 'Twin Bunkers', x: bunker.x, y: bunker.y });
  for (const side of [-1, 1]) {
    const bx = bunker.x + side * 140 - 60;
    const by = bunker.y - 70;
    if (canPlaceRect(bx, by, 120, 26, 16)) walls.push({ id: nextId('bunk'), x: bx, y: by, w: 120, h: 26, kind: 'bunker' });
    if (canPlaceRect(bx, by + 114, 120, 26, 16)) walls.push({ id: nextId('bunk'), x: bx, y: by + 114, w: 120, h: 26, kind: 'bunker' });
    const sideX = side < 0 ? bx : bx + 94;
    if (canPlaceRect(sideX, by + 26, 26, 88, 12)) {
      walls.push({ id: nextId('bunk'), x: sideX, y: by + 26, w: 26, h: 88, kind: 'bunker' });
    }
  }
  for (let i = 0; i < 6; i++) addCrate(bunker.x + rng.range(-170, 170), bunker.y + rng.range(-110, 110), 'bunker');

  // Pine Outpost / Bush Grove
  const pine = poiAnchors.pine;
  pois.push({ name: mapId === 'plantation' ? 'Emerald Grove' : mapId === 'desert' ? 'Dry Scrub' : 'Pine Outpost', x: pine.x, y: pine.y });
  if (canPlaceRect(pine.x - 65, pine.y - 65, 130, 22, 18)) walls.push({ id: nextId('lodge'), x: pine.x - 65, y: pine.y - 65, w: 130, h: 22, kind: 'wall' });
  if (canPlaceRect(pine.x - 65, pine.y + 43, 130, 22, 18)) walls.push({ id: nextId('lodge'), x: pine.x - 65, y: pine.y + 43, w: 130, h: 22, kind: 'wall' });
  const poiBushCount = mapId === 'desert' ? 5 : mapId === 'plantation' ? 22 : 12;
  for (let i = 0; i < poiBushCount; i++) {
    const bx = pine.x + rng.range(-250, 250);
    const by = pine.y + rng.range(-250, 250);
    const br = rng.range(48, 64);
    if (canPlaceCircle(bx, by, br, 8)) bushes.push({ id: nextId('bush'), x: bx, y: by, r: br });
  }
  for (let i = 0; i < 5; i++) addCrate(pine.x + rng.range(-160, 160), pine.y + rng.range(-160, 160), 'pine');

  // Fuel Depot
  const fuel = poiAnchors.fuel;
  pois.push({ name: mapId === 'desert' ? 'Oil Rig' : 'Fuel Depot', x: fuel.x, y: fuel.y });
  for (const px of [-90, 90]) {
    for (const py of [-90, 90]) {
      if (canPlaceRect(fuel.x + px - 22, fuel.y + py - 22, 44, 44, 18)) {
        walls.push({ id: nextId('pillar'), x: fuel.x + px - 22, y: fuel.y + py - 22, w: 44, h: 44, kind: 'wall' });
      }
    }
  }
  for (let i = 0; i < 6; i++) addCrate(fuel.x + rng.range(-170, 170), fuel.y + rng.range(-170, 170), 'fuel');
  for (let i = 0; i < 7; i++) addBarrel(fuel.x + rng.range(-160, 160), fuel.y + rng.range(-160, 160));

  // 3. Biome-specific wilderness scatter
  const rockAttempts = mapId === 'desert' ? 44 : mapId === 'islands' ? 32 : 28;
  for (let i = 0; i < rockAttempts; i++) {
    const rx = rng.range(180, WORLD_SIZE - 180);
    const ry = rng.range(180, WORLD_SIZE - 180);
    const rr = rng.range(24, 44);
    if (canPlaceCircle(rx, ry, rr, 52)) rocks.push({ id: nextId('rock'), x: rx, y: ry, r: rr });
  }

  const coverAttempts = mapId === 'desert' ? 24 : 16;
  for (let i = 0; i < coverAttempts; i++) {
    const horizontal = rng.next() > 0.5;
    const w = horizontal ? rng.range(90, 160) : 26;
    const h = horizontal ? 26 : rng.range(90, 160);
    const wx = rng.range(200, WORLD_SIZE - 200 - w);
    const wy = rng.range(200, WORLD_SIZE - 200 - h);
    if (canPlaceRect(wx, wy, w, h, 64)) walls.push({ id: nextId('cover'), x: wx, y: wy, w, h, kind: 'wall' });
  }

  // Plantation rows + dense bushes on plantation map
  if (mapId === 'plantation') {
    for (let rx = 320; rx <= WORLD_SIZE - 320; rx += 220) {
      for (let ry = 320; ry <= WORLD_SIZE - 320; ry += 210) {
        if (rng.next() < 0.72) {
          const bx = rx + rng.range(-35, 35);
          const by = ry + rng.range(-35, 35);
          const br = rng.range(48, 62);
          if (canPlaceCircle(bx, by, br, 8)) bushes.push({ id: nextId('bush'), x: bx, y: by, r: br });
        }
      }
    }
  }

  const wildBushes = mapId === 'desert' ? 12 : mapId === 'plantation' ? 75 : 36;
  for (let i = 0; i < wildBushes; i++) {
    const bx = rng.range(180, WORLD_SIZE - 180);
    const by = rng.range(180, WORLD_SIZE - 180);
    const br = rng.range(48, 62);
    if (canPlaceCircle(bx, by, br, 12)) bushes.push({ id: nextId('bush'), x: bx, y: by, r: br });
  }

  const wildCrates = mapId === 'desert' ? 42 : 34;
  for (let i = 0; i < wildCrates; i++) {
    addCrate(rng.range(200, WORLD_SIZE - 200), rng.range(200, WORLD_SIZE - 200));
  }

  for (let i = 0; i < 16; i++) {
    addBarrel(rng.range(200, WORLD_SIZE - 200), rng.range(200, WORLD_SIZE - 200));
  }

  const flightPath = createFlightPath(rng);

  return {
    map: {
      seed,
      mapId,
      baseTerrain,
      landZones,
      waterZones,
      bridges,
      walls,
      rocks,
      bushes,
      pois,
      flightPath,
    },
    crates,
    barrels,
  };
}

function getPoiAnchors(mapId: MapId, rng: SeededRng) {
  if (mapId === 'islands') {
    return {
      citadel: { x: 1600, y: 1600 },
      cargo: { x: 1600 + rng.range(-70, 70), y: 600 + rng.range(-70, 70) },
      bunker: { x: 2600 + rng.range(-70, 70), y: 1600 + rng.range(-70, 70) },
      pine: { x: 600 + rng.range(-70, 70), y: 1600 + rng.range(-70, 70) },
      fuel: { x: 1600 + rng.range(-70, 70), y: 2600 + rng.range(-70, 70) },
    };
  }

  if (mapId === 'river') {
    // Shift Citadel North of the central river so buildings don't sit on riverbanks
    return {
      citadel: { x: 1600 + rng.range(-120, 120), y: 1080 + rng.range(-60, 60) },
      cargo: { x: 740 + rng.range(-100, 100), y: 740 + rng.range(-100, 100) },
      bunker: { x: 2460 + rng.range(-100, 100), y: 740 + rng.range(-100, 100) },
      pine: { x: 740 + rng.range(-100, 100), y: 2440 + rng.range(-100, 100) },
      fuel: { x: 2460 + rng.range(-100, 100), y: 2440 + rng.range(-100, 100) },
    };
  }

  if (mapId === 'plantation') {
    return {
      citadel: { x: 1600 + rng.range(-120, 120), y: 1120 + rng.range(-60, 60) },
      cargo: { x: 760 + rng.range(-120, 120), y: 760 + rng.range(-120, 120) },
      bunker: { x: 2440 + rng.range(-120, 120), y: 760 + rng.range(-120, 120) },
      pine: { x: 760 + rng.range(-120, 120), y: 2440 + rng.range(-120, 120) },
      fuel: { x: 2440 + rng.range(-120, 120), y: 2440 + rng.range(-120, 120) },
    };
  }

  return {
    citadel: { x: 1600 + rng.range(-150, 150), y: 1600 + rng.range(-150, 150) },
    cargo: { x: 760 + rng.range(-120, 120), y: 760 + rng.range(-120, 120) },
    bunker: { x: 2440 + rng.range(-120, 120), y: 760 + rng.range(-120, 120) },
    pine: { x: 760 + rng.range(-120, 120), y: 2440 + rng.range(-120, 120) },
    fuel: { x: 2440 + rng.range(-120, 120), y: 2440 + rng.range(-120, 120) },
  };
}

function createFlightPath(rng: SeededRng): FlightPath {
  const entryAngle = rng.range(0, Math.PI * 2);
  const exitAngle = entryAngle + Math.PI + rng.range(-0.35, 0.35);
  const radius = 1480;
  const cx = WORLD_SIZE / 2;
  const cy = WORLD_SIZE / 2;

  const startX = cx + Math.cos(entryAngle) * radius;
  const startY = cy + Math.sin(entryAngle) * radius;
  const endX = cx + Math.cos(exitAngle) * radius;
  const endY = cy + Math.sin(exitAngle) * radius;

  return {
    startX,
    startY,
    endX,
    endY,
    elapsed: 0,
    duration: FLIGHT_DURATION,
    planeX: startX,
    planeY: startY,
    angle: Math.atan2(endY - startY, endX - startX),
  };
}
