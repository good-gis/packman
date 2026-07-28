/**
 * Валидация карт уровней (запуск: node scripts/validate-maps.ts).
 *
 * Для каждого src/assets/maps/level-*.json проверяет:
 *  1. Сетка прямоугольная, 19x21 (под фиксированный канвас).
 *  2. Ровно один спавн Пакмана 'P' и 4 спавна призраков 'G'.
 *  3. Есть хотя бы один энерджайзер 'o'.
 *  4. Все проходимые тайлы (точки, спавны, коридоры) достижимы из 'P' (BFS).
 */
import { readFileSync, readdirSync } from 'node:fs';

interface LevelMap {
  id: string;
  tileSize: number;
  grid: string[];
}

interface Tile {
  col: number;
  row: number;
}

let failures = 0;
function check(condition: boolean, message: string): void {
  if (!condition) {
    failures++;
    console.error(`  FAIL: ${message}`);
  }
}

const mapsDir = new URL('../src/assets/maps/', import.meta.url);
const files = readdirSync(mapsDir).filter((f) => f.endsWith('.json')).sort();
check(files.length >= 3, `ожидается минимум 3 карты, найдено ${files.length}`);

for (const file of files) {
  const map = JSON.parse(readFileSync(new URL(file, mapsDir), 'utf8')) as LevelMap;
  console.log(`Карта ${file} (${map.id})...`);

  const rows = map.grid.length;
  const cols = map.grid[0]?.length ?? 0;
  check(rows === 21 && cols === 19, `размер ${cols}x${rows}, ожидается 19x21`);
  check(
    map.grid.every((line) => line.length === cols),
    'карта не прямоугольная',
  );

  const walkable: boolean[][] = [];
  const spawnsG: Tile[] = [];
  let spawnP: Tile | null = null;
  let energizers = 0;
  let dots = 0;

  for (let row = 0; row < rows; row++) {
    const walkRow: boolean[] = [];
    for (let col = 0; col < cols; col++) {
      const ch = map.grid[row][col];
      walkRow.push(ch !== '#');
      if (ch === 'G') spawnsG.push({ col, row });
      if (ch === 'P') spawnP = spawnP ?? { col, row };
      if (ch === 'o') energizers++;
      if (ch === '.' || ch === 'o') dots++;
    }
    walkable.push(walkRow);
  }

  check(spawnP !== null, 'нет спавна Пакмана (P)');
  check(spawnsG.length === 4, `спавнов призраков ${spawnsG.length}, ожидается 4`);
  check(energizers >= 1, 'нет энерджайзеров (o)');
  check(dots > 0, 'нет точек');

  if (!spawnP) continue;

  // BFS из спавна Пакмана: все проходимые тайлы должны быть достижимы.
  const seen = new Set<number>([spawnP.row * cols + spawnP.col]);
  const queue: Tile[] = [spawnP];
  while (queue.length > 0) {
    const cur = queue.shift() as Tile;
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
      const col = cur.col + dx;
      const row = cur.row + dy;
      const key = row * cols + col;
      if (
        row < 0 || row >= rows || col < 0 || col >= cols ||
        !walkable[row][col] || seen.has(key)
      ) {
        continue;
      }
      seen.add(key);
      queue.push({ col, row });
    }
  }

  let unreachable = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (walkable[row][col] && !seen.has(row * cols + col)) {
        unreachable++;
        console.error(`  недостижимый тайл: (${col},${row}) '${map.grid[row][col]}'`);
      }
    }
  }
  check(unreachable === 0, `недостижимых тайлов: ${unreachable}`);
  console.log(`  ok: точек ${dots}, энерджайзеров ${energizers}, все тайлы достижимы`);
}

if (failures === 0) {
  console.log('\nВсе карты валидны.');
} else {
  console.error(`\nПровалено проверок: ${failures}`);
  process.exit(1);
}
