/**
 * Генератор исходников иконки и сплэш-скрина для @capacitor/assets.
 * Запуск: `node scripts/generate-assets.mjs` (или npm run assets:generate).
 * Зависимостей нет — PNG собирается вручную через node:zlib.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const BG = [0x0a, 0x0a, 0x1a, 0xff]; // #0a0a1a
const FG = [0xff, 0xd5, 0x4a, 0xff]; // #ffd54a

/** CRC32 для PNG-чанков. */
function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** Рисует «пакмана»: жёлтый круг с вырезанным клином справа. */
function renderPacman(size, radius) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const c = (size - 1) / 2;
  const wedgeHalfAngle = Math.PI / 7; // половина угла «рта»
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // фильтр PNG: none
    for (let x = 0; x < size; x++) {
      const dx = x - c;
      const dy = y - c;
      const dist = Math.hypot(dx, dy);
      let color = BG;
      if (dist <= radius) {
        const angle = Math.atan2(dy, dx);
        const inMouth = Math.abs(angle) < wedgeHalfAngle && dx > 0;
        if (!inMouth) color = FG;
      }
      const p = rowStart + 1 + x * 4;
      raw[p] = color[0];
      raw[p + 1] = color[1];
      raw[p + 2] = color[2];
      raw[p + 3] = color[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('resources', { recursive: true });
writeFileSync('resources/icon.png', renderPacman(1024, 420));
writeFileSync('resources/splash.png', renderPacman(2732, 500));
writeFileSync('resources/splash-dark.png', renderPacman(2732, 500));
console.log('resources/icon.png, resources/splash.png, resources/splash-dark.png созданы');
