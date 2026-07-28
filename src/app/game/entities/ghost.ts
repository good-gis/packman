import Phaser from 'phaser';
import {
  Direction,
  OPPOSITE_DIRECTION,
  Tile,
  bfsDirection,
  blinkyTarget,
  clydeTarget,
  directionToward,
  inkyTarget,
  pinkyTarget,
  randomDirection,
} from '../logic/ghost-ai';

export type GhostName = 'blinky' | 'pinky' | 'inky' | 'clyde';

/** chase — охота; frightened — испуг (синий); eaten — съеден, возвращается на спавн («глаза»). */
export type GhostMode = 'chase' | 'frightened' | 'eaten';

/** Контекст одного тика, который сцена передаёт каждому призраку. */
export interface GhostUpdateContext {
  walkable: readonly (readonly boolean[])[];
  pacmanTile: Tile;
  pacmanDir: Direction;
  blinkyTile: Tile;
  /** Глобальный режим испуга активен (нужен призраку, чтобы вернуться в него после поедания). */
  frightened: boolean;
}

const SPEED_CHASE = 80;
const SPEED_FRIGHTENED = 55;
const SPEED_EATEN = 160;

/** Период смены кадра «ножек», мс. */
const LEG_FRAME_MS = 180;

/**
 * Призрак: движение по сетке (как у Пакмана) + выбор направления
 * через целевой тайл (target tile) на каждом перекрёстке.
 *
 * Текстуры ожидаются уже сгенерированными сценой:
 *  - `ghost-<name>-1|2`   — обычный режим, 2 кадра ножек;
 *  - `ghost-fright-1|2`   — испуг;
 *  - `ghost-flash-1|2`    — мигание перед концом испуга;
 *  - `ghost-eyes`         — только глаза (режим eaten).
 */
export class Ghost extends Phaser.GameObjects.Sprite {
  readonly ghostName: GhostName;
  mode: GhostMode = 'chase';

  private dir: Direction = 'none';
  private readonly tileSize: number;
  private readonly spawnTile: Tile;
  private readonly scatterTile: Tile;
  /** Переиспользуемый тайл для pickDirection — без аллокаций в горячем цикле. */
  private readonly scratchTile: Tile = { col: 0, row: 0 };
  private flashing = false;
  private legFrame = 0;
  private legTimer = 0;

  constructor(
    scene: Phaser.Scene,
    ghostName: GhostName,
    spawnTile: Tile,
    scatterTile: Tile,
    tileSize: number,
  ) {
    super(
      scene,
      (spawnTile.col + 0.5) * tileSize,
      (spawnTile.row + 0.5) * tileSize,
      `ghost-${ghostName}-1`,
    );
    this.ghostName = ghostName;
    this.spawnTile = spawnTile;
    this.scatterTile = scatterTile;
    this.tileSize = tileSize;
    scene.add.existing(this);
    this.setDepth(3);
  }

  /**
   * Текущий тайл призрака. Пишет результат в переданный объект `out`,
   * чтобы не выделять память в горячем цикле (GC-паузы на слабых устройствах).
   */
  writeTile(out: Tile): Tile {
    out.col = Math.floor(this.x / this.tileSize);
    out.row = Math.floor(this.y / this.tileSize);
    return out;
  }

  get currentSpeed(): number {
    switch (this.mode) {
      case 'eaten':
        return SPEED_EATEN;
      case 'frightened':
        return SPEED_FRIGHTENED;
      default:
        return SPEED_CHASE;
    }
  }

  /** Движение и выбор направления. Вызывается из update сцены. */
  updateGhost(deltaMs: number, ctx: GhostUpdateContext): void {
    const step = Math.min((this.currentSpeed * deltaMs) / 1000, this.tileSize / 4);
    const tileCol = Math.floor(this.x / this.tileSize);
    const tileRow = Math.floor(this.y / this.tileSize);
    const centerX = (tileCol + 0.5) * this.tileSize;
    const centerY = (tileRow + 0.5) * this.tileSize;

    const nearCenter =
      Math.abs(this.x - centerX) <= step && Math.abs(this.y - centerY) <= step;

    if (nearCenter) {
      this.setPosition(centerX, centerY);

      // «Глаза» добрались до дома — оживаем.
      if (
        this.mode === 'eaten' &&
        tileCol === this.spawnTile.col &&
        tileRow === this.spawnTile.row
      ) {
        this.mode = ctx.frightened ? 'frightened' : 'chase';
        this.dir = 'none';
        this.refreshTexture();
      }

      this.scratchTile.col = tileCol;
      this.scratchTile.row = tileRow;
      this.dir = this.pickDirection(ctx, this.scratchTile);
    }

    switch (this.dir) {
      case 'left':
      case 'right':
        this.x += (this.dir === 'right' ? step : -step);
        this.y = centerY;
        break;
      case 'up':
      case 'down':
        this.y += (this.dir === 'down' ? step : -step);
        this.x = centerX;
        break;
    }

    // Анимация ножек: чередуем два кадра текстуры.
    this.legTimer += deltaMs;
    if (this.legTimer >= LEG_FRAME_MS) {
      this.legTimer = 0;
      this.legFrame = 1 - this.legFrame;
      this.refreshTexture();
    }
  }

  /** Включить/выключить режим испуга. При смене режима призрак разворачивается (как в оригинале). */
  setFrightened(active: boolean): void {
    if (this.mode === 'eaten') {
      return;
    }
    this.mode = active ? 'frightened' : 'chase';
    if (!active) {
      this.flashing = false;
    }
    this.dir = OPPOSITE_DIRECTION[this.dir];
    this.refreshTexture();
  }

  /** Мигание «испуг скоро кончится». */
  setFlashing(flashing: boolean): void {
    if (this.mode !== 'frightened') {
      return;
    }
    this.flashing = flashing;
    this.refreshTexture();
  }

  /** Пакман съел испуганного призрака: превращаемся в «глаза» и летим домой. */
  eat(): void {
    this.mode = 'eaten';
    this.flashing = false;
    this.refreshTexture();
  }

  /** Полный сброс на стартовую позицию (смерть Пакмана / рестарт уровня). */
  resetToSpawn(): void {
    this.setPosition(
      (this.spawnTile.col + 0.5) * this.tileSize,
      (this.spawnTile.row + 0.5) * this.tileSize,
    );
    this.mode = 'chase';
    this.dir = 'none';
    this.flashing = false;
    this.legFrame = 0;
    this.refreshTexture();
  }

  private pickDirection(ctx: GhostUpdateContext, tile: Tile): Direction {
    if (this.mode === 'eaten') {
      // BFS гарантированно доводит «глаза» до дома (жадный алгоритм может зациклиться).
      const bfs = bfsDirection(ctx.walkable, tile, this.spawnTile);
      return bfs !== 'none'
        ? bfs
        : directionToward(ctx.walkable, tile, this.dir, this.spawnTile);
    }
    if (this.mode === 'frightened') {
      return randomDirection(ctx.walkable, tile, this.dir);
    }
    return directionToward(ctx.walkable, tile, this.dir, this.chaseTarget(ctx, tile));
  }

  private chaseTarget(ctx: GhostUpdateContext, tile: Tile): Tile {
    switch (this.ghostName) {
      case 'blinky':
        return blinkyTarget(ctx.pacmanTile);
      case 'pinky':
        return pinkyTarget(ctx.pacmanTile, ctx.pacmanDir);
      case 'inky':
        return inkyTarget(ctx.pacmanTile, ctx.pacmanDir, ctx.blinkyTile);
      case 'clyde':
        return clydeTarget(ctx.pacmanTile, tile, this.scatterTile);
    }
  }

  private refreshTexture(): void {
    const frame = this.legFrame + 1;
    if (this.mode === 'eaten') {
      this.setTexture('ghost-eyes');
    } else if (this.mode === 'frightened') {
      this.setTexture(this.flashing ? `ghost-flash-${frame}` : `ghost-fright-${frame}`);
    } else {
      this.setTexture(`ghost-${this.ghostName}-${frame}`);
    }
  }
}
