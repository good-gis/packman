/**
 * Тестовый сценарий ИИ призраков (запуск: node scripts/test-ghost-ai.ts).
 *
 * Имитирует движение 4 призраков и Пакмана по реальной карте level-1.json
 * (потайловая модель: каждый тик актёр переходит в соседний тайл по правилам
 * выбора направления из ghost-ai) и проверяет:
 *  1. Призраки никогда не заходят в стены и не застревают (проходят >= 15 уникальных тайлов).
 *  2. Режим Frightened: случайные направления, но по-прежнему без стен.
 *  3. Режим Eaten: призрак возвращается на свой спавн за разумное число тиков.
 *  4. Целевые тайлы Pinky/Inky/Clyde вычисляются без ошибок на всех тиках.
 */
import { readFileSync } from 'node:fs';
import type { Direction, Tile } from '../src/app/game/logic/ghost-ai.ts';
import {
  OPPOSITE_DIRECTION,
  availableDirections,
  bfsDirection,
  blinkyTarget,
  clydeTarget,
  directionToward,
  inkyTarget,
  isWalkable,
  neighborTile,
  pinkyTarget,
  randomDirection,
} from '../src/app/game/logic/ghost-ai.ts';

// ---------- Утилиты ----------

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let failures = 0;
function check(condition: boolean, message: string): void {
  if (!condition) {
    failures++;
    console.error(`  FAIL: ${message}`);
  }
}

// ---------- Загрузка карты ----------

const mapUrl = new URL('../src/assets/maps/level-1.json', import.meta.url);
const levelMap = JSON.parse(readFileSync(mapUrl, 'utf8')) as {
  grid: string[];
};

const rows = levelMap.grid.length;
const cols = levelMap.grid[0].length;
const walkable: boolean[][] = [];
const ghostSpawns: Tile[] = [];
let pacmanStart: Tile = { col: 1, row: 1 };

for (let row = 0; row < rows; row++) {
  const walkRow: boolean[] = [];
  for (let col = 0; col < cols; col++) {
    const ch = levelMap.grid[row][col];
    walkRow.push(ch !== '#');
    if (ch === 'G') ghostSpawns.push({ col, row });
    if (ch === 'P') pacmanStart = { col, row };
  }
  walkable.push(walkRow);
}

check(ghostSpawns.length === 4, `на карте должно быть 4 спавна призраков, найдено ${ghostSpawns.length}`);

// ---------- Актёры ----------

interface Actor {
  tile: Tile;
  dir: Direction;
}

type GhostName = 'blinky' | 'pinky' | 'inky' | 'clyde';
type GhostMode = 'chase' | 'frightened' | 'eaten';

interface TestGhost extends Actor {
  name: GhostName;
  spawn: Tile;
  scatter: Tile;
  mode: GhostMode;
  visited: Set<string>;
}

const GHOST_NAMES: readonly GhostName[] = ['blinky', 'pinky', 'inky', 'clyde'];
const corners: Tile[] = [
  { col: cols - 2, row: 1 },
  { col: 1, row: 1 },
  { col: cols - 2, row: rows - 2 },
  { col: 1, row: rows - 2 },
];

const rng = mulberry32(42);

const ghosts: TestGhost[] = ghostSpawns.map((spawn, i) => ({
  name: GHOST_NAMES[i],
  spawn,
  scatter: corners[i],
  tile: { ...spawn },
  dir: 'none',
  mode: 'chase',
  visited: new Set<string>(),
}));

const pacman: Actor = { tile: { ...pacmanStart }, dir: 'none' };

function assertOnWalkable(actor: Actor, label: string, tick: number): void {
  check(
    isWalkable(walkable, actor.tile.col, actor.tile.row),
    `${label} зашёл в стену на тике ${tick}: (${actor.tile.col},${actor.tile.row})`,
  );
}

function chaseTarget(ghost: TestGhost, blinky: TestGhost): Tile {
  switch (ghost.name) {
    case 'blinky':
      return blinkyTarget(pacman.tile);
    case 'pinky':
      return pinkyTarget(pacman.tile, pacman.dir);
    case 'inky':
      return inkyTarget(pacman.tile, pacman.dir, blinky.tile);
    case 'clyde':
      return clydeTarget(pacman.tile, ghost.tile, ghost.scatter);
  }
}

function pickGhostDirection(ghost: TestGhost, blinky: TestGhost): Direction {
  if (ghost.mode === 'eaten') {
    return directionToward(walkable, ghost.tile, ghost.dir, ghost.spawn);
  }
  if (ghost.mode === 'frightened') {
    return randomDirection(walkable, ghost.tile, ghost.dir, rng);
  }
  return directionToward(walkable, ghost.tile, ghost.dir, chaseTarget(ghost, blinky));
}

function moveActor(actor: Actor, dir: Direction): void {
  if (dir === 'none') return;
  actor.tile = neighborTile(actor.tile, dir);
  actor.dir = dir;
}

// ---------- Сценарий 1: 20 000 тиков охоты с переключением в испуг и обратно ----------

console.log('Сценарий 1: погоня (20 000 тиков, испуг на тиках 8000–12000)...');
const blinky = ghosts[0];

for (let tick = 0; tick < 20_000; tick++) {
  // Переключение режимов.
  if (tick === 8_000) {
    for (const g of ghosts) {
      if (g.mode !== 'eaten') {
        g.mode = 'frightened';
        g.dir = OPPOSITE_DIRECTION[g.dir]; // разворот при смене режима
      }
    }
  }
  if (tick === 12_000) {
    for (const g of ghosts) {
      if (g.mode === 'frightened') g.mode = 'chase';
    }
  }

  // Пакман: случайный блуждающий игрок.
  const pacOptions = availableDirections(walkable, pacman.tile, 'none');
  moveActor(pacman, pacOptions[Math.floor(rng() * pacOptions.length)]);
  assertOnWalkable(pacman, 'Пакман', tick);

  for (const ghost of ghosts) {
    moveActor(ghost, pickGhostDirection(ghost, blinky));
    assertOnWalkable(ghost, `Призрак ${ghost.name}`, tick);
    ghost.visited.add(`${ghost.tile.col},${ghost.tile.row}`);
  }
}

for (const ghost of ghosts) {
  check(
    ghost.visited.size >= 15,
    `призрак ${ghost.name} застрял: посетил всего ${ghost.visited.size} уникальных тайлов`,
  );
}
console.log(
  `  посещено тайлов: ${ghosts.map((g) => `${g.name}=${g.visited.size}`).join(', ')}`,
);

// ---------- Сценарий 2: съеденный призрак возвращается домой ----------

console.log('Сценарий 2: режим eaten — возврат на спавн...');
for (const ghost of ghosts) {
  // Ставим призрака в самый дальний от спавна угол.
  ghost.tile = { ...ghost.scatter };
  ghost.dir = 'none';
  ghost.mode = 'eaten';

  let ticks = 0;
  const LIMIT = rows * cols;
  while (
    (ghost.tile.col !== ghost.spawn.col || ghost.tile.row !== ghost.spawn.row) &&
    ticks < LIMIT
  ) {
    // Как в игре: BFS до дома с жадным фолбэком.
    const bfs = bfsDirection(walkable, ghost.tile, ghost.spawn);
    moveActor(
      ghost,
      bfs !== 'none' ? bfs : directionToward(walkable, ghost.tile, ghost.dir, ghost.spawn),
    );
    assertOnWalkable(ghost, `Призрак ${ghost.name} (eaten)`, ticks);
    ticks++;
  }
  check(
    ghost.tile.col === ghost.spawn.col && ghost.tile.row === ghost.spawn.row,
    `призрак ${ghost.name} не добрался до спавна за ${LIMIT} тиков`,
  );
  console.log(`  ${ghost.name}: добрался за ${ticks} тиков`);
  ghost.mode = 'chase';
}

// ---------- Сценарий 3: испуг не ведёт в стены ----------

console.log('Сценарий 3: frightened — 5 000 тиков случайных направлений...');
for (const ghost of ghosts) {
  ghost.mode = 'frightened';
}
for (let tick = 0; tick < 5_000; tick++) {
  for (const ghost of ghosts) {
    moveActor(ghost, randomDirection(walkable, ghost.tile, ghost.dir, rng));
    assertOnWalkable(ghost, `Призрак ${ghost.name} (frightened)`, tick);
  }
}
for (const ghost of ghosts) {
  ghost.mode = 'chase';
}

// ---------- Итог ----------

if (failures === 0) {
  console.log('\nВсе сценарии пройдены: стен нет, застреваний нет, режимы переключаются.');
} else {
  console.error(`\nПровалено проверок: ${failures}`);
  process.exit(1);
}
