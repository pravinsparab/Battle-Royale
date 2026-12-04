import { GRID_CELL_SIZE, GRID_COLS, WORLD_SIZE } from './constants';

export class SpatialGrid<T> {
  private readonly cells: T[][];

  constructor() {
    this.cells = Array.from({ length: GRID_COLS * GRID_COLS }, () => []);
  }

  clear(): void {
    for (let i = 0; i < this.cells.length; i++) {
      this.cells[i].length = 0;
    }
  }

  insertCircle(item: T, x: number, y: number, r: number): void {
    this.insertBounds(item, x - r, y - r, x + r, y + r);
  }

  insertRect(item: T, x: number, y: number, w: number, h: number): void {
    this.insertBounds(item, x, y, x + w, y + h);
  }

  insertBounds(item: T, minX: number, minY: number, maxX: number, maxY: number): void {
    const c0 = clampCell(Math.floor(minX / GRID_CELL_SIZE));
    const r0 = clampCell(Math.floor(minY / GRID_CELL_SIZE));
    const c1 = clampCell(Math.floor(maxX / GRID_CELL_SIZE));
    const r1 = clampCell(Math.floor(maxY / GRID_CELL_SIZE));

    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * GRID_COLS;
      for (let c = c0; c <= c1; c++) {
        this.cells[rowOffset + c].push(item);
      }
    }
  }

  queryRadius(x: number, y: number, r: number): T[] {
    const c0 = clampCell(Math.floor((x - r) / GRID_CELL_SIZE));
    const r0 = clampCell(Math.floor((y - r) / GRID_CELL_SIZE));
    const c1 = clampCell(Math.floor((x + r) / GRID_CELL_SIZE));
    const r1 = clampCell(Math.floor((y + r) / GRID_CELL_SIZE));

    const seen = new Set<T>();
    const result: T[] = [];

    for (let row = r0; row <= r1; row++) {
      const rowOffset = row * GRID_COLS;
      for (let col = c0; col <= c1; col++) {
        const bucket = this.cells[rowOffset + col];
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          if (!seen.has(item)) {
            seen.add(item);
            result.push(item);
          }
        }
      }
    }

    return result;
  }

  querySegment(x1: number, y1: number, x2: number, y2: number, pad = 24): T[] {
    const minX = Math.max(0, Math.min(x1, x2) - pad);
    const minY = Math.max(0, Math.min(y1, y2) - pad);
    const maxX = Math.min(WORLD_SIZE, Math.max(x1, x2) + pad);
    const maxY = Math.min(WORLD_SIZE, Math.max(y1, y2) + pad);

    const c0 = clampCell(Math.floor(minX / GRID_CELL_SIZE));
    const r0 = clampCell(Math.floor(minY / GRID_CELL_SIZE));
    const c1 = clampCell(Math.floor(maxX / GRID_CELL_SIZE));
    const r1 = clampCell(Math.floor(maxY / GRID_CELL_SIZE));

    const seen = new Set<T>();
    const result: T[] = [];

    for (let row = r0; row <= r1; row++) {
      const rowOffset = row * GRID_COLS;
      for (let col = c0; col <= c1; col++) {
        const bucket = this.cells[rowOffset + col];
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          if (!seen.has(item)) {
            seen.add(item);
            result.push(item);
          }
        }
      }
    }

    return result;
  }
}

function clampCell(idx: number): number {
  if (idx < 0) return 0;
  if (idx >= GRID_COLS) return GRID_COLS - 1;
  return idx;
}
