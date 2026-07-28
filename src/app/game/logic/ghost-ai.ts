/**
 * Чистая (без Phaser) логика навигации по сетке и ИИ призраков.
 *
 * Модуль намеренно не импортирует ничего, чтобы его можно было
 * запускать напрямую в Node (см. scripts/test-ghost-ai.ts).
 */

export type Direction = 'up' | 'down' | 'left' | 'right' | 'none';

export interface Tile {
  col: number;
  row: number;
}

export interface Vec {
  x: number;
  y: number;
}

export const DIRECTION_VECTORS: Record<Direction, Vec> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  none: { x: 0, y: 0 },
};

export const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
  none: 'none',
};

/** Порядок перебора направлений (как в оригинальном Pac-Man: up, left, down, right). */
const DIRECTION_PRIORITY: readonly Direction[] = ['up', 'left', 'down', 'right'];

export function isWalkable(
  walkable: readonly (readonly boolean[])[],
  col: number,
  row: number,
): boolean {
  return (
    row >= 0 && row < walkable.length && col >= 0 && col < (walkable[row]?.length ?? 0) && walkable[row][col]
  );
}

export function neighborTile(tile: Tile, dir: Direction): Tile {
  const v = DIRECTION_VECTORS[dir];
  return { col: tile.col + v.x, row: tile.row + v.y };
}

/**
 * Допустимые направления из тайла: без стен и без разворота на 180°
 * (разворот разрешён только в тупике — как в оригинале).
 */
export function availableDirections(
  walkable: readonly (readonly boolean[])[],
  tile: Tile,
  currentDir: Direction,
): Direction[] {
  const result: Direction[] = [];
  for (const dir of DIRECTION_PRIORITY) {
    if (dir === OPPOSITE_DIRECTION[currentDir]) {
      continue;
    }
    const next = neighborTile(tile, dir);
    if (isWalkable(walkable, next.col, next.row)) {
      result.push(dir);
    }
  }

  if (result.length === 0 && currentDir !== 'none') {
    // Тупик: единственный выход — назад.
    const back = OPPOSITE_DIRECTION[currentDir];
    const next = neighborTile(tile, back);
    if (isWalkable(walkable, next.col, next.row)) {
      result.push(back);
    }
  }
  return result;
}

/**
 * Классический жадный выбор направления призрака: из допустимых направлений
 * берётся то, что минимизирует евклидово расстояние до целевого тайла.
 */
export function directionToward(
  walkable: readonly (readonly boolean[])[],
  tile: Tile,
  currentDir: Direction,
  target: Tile,
): Direction {
  const options = availableDirections(walkable, tile, currentDir);
  let best: Direction = 'none';
  let bestDist = Number.POSITIVE_INFINITY;

  for (const dir of options) {
    const next = neighborTile(tile, dir);
    const dist = (next.col - target.col) ** 2 + (next.row - target.row) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = dir;
    }
  }
  return best;
}

/** Случайное направление из допустимых (режим Frightened). */
export function randomDirection(
  walkable: readonly (readonly boolean[])[],
  tile: Tile,
  currentDir: Direction,
  rng: () => number = Math.random,
): Direction {
  const options = availableDirections(walkable, tile, currentDir);
  if (options.length === 0) {
    return 'none';
  }
  return options[Math.floor(rng() * options.length)];
}

/**
 * Кратчайший путь (BFS) от `from` до `to`: возвращает первое направление шага.
 * Используется для режима Eaten — жадный алгоритм на «петляющих» картах
 * может зациклиться, BFS гарантированно доводит «глаза» до дома.
 */
export function bfsDirection(
  walkable: readonly (readonly boolean[])[],
  from: Tile,
  to: Tile,
): Direction {
  if (from.col === to.col && from.row === to.row) {
    return 'none';
  }

  const rows = walkable.length;
  const cols = walkable[0]?.length ?? 0;
  const key = (col: number, row: number): number => row * cols + col;
  const fromKey = key(from.col, from.row);
  const toKey = key(to.col, to.row);

  const visited = new Set<number>([fromKey]);
  const prev = new Map<number, number>();
  const queue: Tile[] = [{ ...from }];

  while (queue.length > 0 && !visited.has(toKey)) {
    const cur = queue.shift() as Tile;
    for (const dir of DIRECTION_PRIORITY) {
      const next = neighborTile(cur, dir);
      const nextKey = key(next.col, next.row);
      if (!isWalkable(walkable, next.col, next.row) || visited.has(nextKey)) {
        continue;
      }
      visited.add(nextKey);
      prev.set(nextKey, key(cur.col, cur.row));
      queue.push(next);
    }
  }

  if (!visited.has(toKey)) {
    return 'none';
  }

  // Откатываемся от цели к первому шагу из `from`.
  let cur = toKey;
  let parent = prev.get(cur);
  while (parent !== undefined && parent !== fromKey) {
    cur = parent;
    parent = prev.get(cur);
  }

  const dCol = (cur % cols) - from.col;
  const dRow = Math.floor(cur / cols) - from.row;
  if (dCol === 1) return 'right';
  if (dCol === -1) return 'left';
  if (dRow === 1) return 'down';
  if (dRow === -1) return 'up';
  return 'none';
}

// ---------- Целевые тайлы призраков ----------

/** Blinky (красный): целится прямо в текущий тайл Пакмана. */
export function blinkyTarget(pacman: Tile): Tile {
  return { ...pacman };
}

/** Pinky (розовый): на 4 тайла вперёд по направлению взгляда Пакмана. */
export function pinkyTarget(pacman: Tile, pacmanDir: Direction): Tile {
  const v = DIRECTION_VECTORS[pacmanDir];
  return { col: pacman.col + v.x * 4, row: pacman.row + v.y * 4 };
}

/**
 * Inky (голубой): фланг/засада. Берём точку на 2 тайла впереди Пакмана
 * и отражаем её относительно позиции Blinky.
 */
export function inkyTarget(pacman: Tile, pacmanDir: Direction, blinky: Tile): Tile {
  const v = DIRECTION_VECTORS[pacmanDir];
  const pivot: Tile = { col: pacman.col + v.x * 2, row: pacman.row + v.y * 2 };
  return {
    col: pivot.col + (pivot.col - blinky.col),
    row: pivot.row + (pivot.row - blinky.row),
  };
}

/**
 * Clyde (оранжевый): пока расстояние до Пакмана больше 8 тайлов — преследует,
 * ближе — отступает в свой угол (scatter).
 */
export function clydeTarget(pacman: Tile, clyde: Tile, scatterCorner: Tile): Tile {
  const distSq = (clyde.col - pacman.col) ** 2 + (clyde.row - pacman.row) ** 2;
  return distSq > 64 ? { ...pacman } : { ...scatterCorner };
}
