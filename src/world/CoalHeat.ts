import { CELL, COLS, DIRT_TOP_ROW, ROWS, SUB } from '../core/constants';
import type { DirtGrid } from './DirtGrid';
import { SH, SW } from './DirtGrid';
import type { Flood } from './Flood';

/** 60 Hz ticks for a square to go from cold coal to a magma look (~2.5s). */
export const HEAT_FULL_TICKS = 150;
const HEAT_RAMP = 1 / HEAT_FULL_TICKS;
const SKY_SY = (DIRT_TOP_ROW * CELL) / SUB;

export interface FireHit {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Visual heating on coal-round cells. Only coal directly beside magma, or coal
 * touched by Fygar fire, begins to warm. A square takes about 2.5 seconds to
 * look magma-hot; only then may it slowly warm the coal next to it, so the
 * front creeps. Heat is not a kill zone.
 */
export class CoalHeat {
  readonly heat = new Float32Array(COLS * ROWS);
  /** Ticks since ignition, or -1 while cold. */
  readonly age = new Int16Array(COLS * ROWS);
  version = 0;
  active = false;

  reset(): void {
    this.heat.fill(0);
    this.age.fill(-1);
    this.active = false;
    this.version++;
  }

  begin(): void {
    this.heat.fill(0);
    this.age.fill(-1);
    this.active = true;
    this.version++;
  }

  heatAt(c: number, r: number): number {
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return 0;
    return this.heat[r * COLS + c];
  }

  molten(c: number, r: number): boolean {
    return this.heatAt(c, r) >= 1;
  }

  ignite(c: number, r: number): boolean {
    if (c < 0 || c >= COLS || r < DIRT_TOP_ROW || r >= ROWS) return false;
    const i = r * COLS + c;
    if (this.age[i] >= 0) return false;
    this.age[i] = 0;
    this.heat[i] = 0.04;
    this.version++;
    return true;
  }

  update(dirt: DirtGrid, flood: Flood, fires: readonly FireHit[]): void {
    if (!this.active) return;
    this.igniteFromMagma(dirt, flood);
    this.igniteFromFire(dirt, fires);
    this.spread(dirt);
    this.ramp();
  }

  private solid(dirt: DirtGrid, c: number, r: number): boolean {
    if (c < 0 || c >= COLS || r < DIRT_TOP_ROW || r >= ROWS) return false;
    return !dirt.cellOpen(c, r);
  }

  private igniteFromMagma(dirt: DirtGrid, flood: Flood): void {
    if (!flood.active || flood.kind !== 'magma') return;
    const fluid = flood.fluid;
    const open = dirt.open;
    for (let sy = SKY_SY; sy < SH; sy++) {
      for (let sx = 0; sx < SW; sx++) {
        const i = sy * SW + sx;
        if (fluid[i] !== 1 || open[i] !== 1) continue;
        this.igniteIfSolidCoal(dirt, sx - 1, sy);
        this.igniteIfSolidCoal(dirt, sx + 1, sy);
        this.igniteIfSolidCoal(dirt, sx, sy - 1);
        this.igniteIfSolidCoal(dirt, sx, sy + 1);
      }
    }
  }

  private igniteIfSolidCoal(dirt: DirtGrid, sx: number, sy: number): void {
    if (sx < 0 || sx >= SW || sy < SKY_SY || sy >= SH) return;
    if (dirt.open[sy * SW + sx] === 1) return;
    this.ignite(Math.floor(sx / CELL), Math.floor(sy / CELL));
  }

  private igniteFromFire(dirt: DirtGrid, fires: readonly FireHit[]): void {
    for (const f of fires) {
      const x0 = Math.max(0, Math.floor(f.x0) - 1);
      const x1 = Math.min(SW - 1, Math.ceil(f.x1) + 1);
      const y0 = Math.max(SKY_SY, Math.floor(f.y0) - 1);
      const y1 = Math.min(SH - 1, Math.ceil(f.y1) + 1);
      for (let sy = y0; sy <= y1; sy++) {
        for (let sx = x0; sx <= x1; sx++) {
          if (dirt.open[sy * SW + sx] === 1) continue;
          this.ignite(Math.floor(sx / CELL), Math.floor(sy / CELL));
        }
      }
    }
  }

  /** Only fully magma-like squares may start the next coal square warming. */
  private spread(dirt: DirtGrid): void {
    for (let i = 0; i < this.heat.length; i++) {
      if (this.heat[i] < 1) continue;
      const c = i % COLS;
      const r = (i - c) / COLS;
      this.trySpread(dirt, c + 1, r);
      this.trySpread(dirt, c - 1, r);
      this.trySpread(dirt, c, r + 1);
      this.trySpread(dirt, c, r - 1);
    }
  }

  private trySpread(dirt: DirtGrid, c: number, r: number): void {
    if (!this.solid(dirt, c, r)) return;
    this.ignite(c, r);
  }

  private ramp(): void {
    let dirty = false;
    for (let i = 0; i < this.age.length; i++) {
      if (this.age[i] < 0) continue;
      if (this.age[i] < 32000) this.age[i]++;
      if (this.heat[i] < 1) {
        this.heat[i] = Math.min(1, this.heat[i] + HEAT_RAMP);
        dirty = true;
      }
    }
    if (dirty) this.version++;
  }
}
