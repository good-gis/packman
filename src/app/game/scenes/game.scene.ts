import Phaser from 'phaser';
import { Preferences } from '@capacitor/preferences';
import { Subscription } from 'rxjs';
import { GameBridgeService, LevelResult } from '../../core/services/game-bridge.service';
import { MapService } from '../../core/services/map.service';
import { DOT_SCORE, LevelMap } from '../models/level-map.model';
import { Ghost, GhostName, GhostUpdateContext } from '../entities/ghost';
import { SoundManager } from '../sound/sound-manager';
import {
  Direction,
  DIRECTION_VECTORS,
  OPPOSITE_DIRECTION,
  Tile,
} from '../logic/ghost-ai';

const WALL_COLOR = 0x2233cc;
const DOT_COLOR = 0xffd54a;
const PLAYER_COLOR = 0xffe135;

const GHOST_COLORS: Record<GhostName, number> = {
  blinky: 0xff2222,
  pinky: 0xffb8de,
  inky: 0x22deff,
  clyde: 0xffb847,
};

/** Порядок назначения личностей на спавн-тайлы 'G' (слева направо, сверху вниз). */
const GHOST_NAMES: readonly GhostName[] = ['blinky', 'pinky', 'inky', 'clyde'];

/** Длительность испуга и «мигания» перед его концом, мс. */
const FRIGHTENED_MS = 12_000;
const FRIGHTENED_FLASH_MS = 2_500;

/** Базовый бонус за первого съеденного призрака в одной серии испуга. */
const GHOST_BASE_SCORE = 100;

/** Пауза после смерти Пакмана перед респауном, мс. */
const DEATH_ANIMATION_MS = 900;

/** Пауза после сбора последней точки перед загрузкой следующего уровня, мс. */
const LEVEL_COMPLETE_PAUSE_MS = 2_000;

/** Количество жизней в начале новой игры. */
const INITIAL_LIVES = 4;

/** Ключ настройки «звук выключен» в офлайн-хранилище. */
const MUTED_KEY = 'packman:muted';

/** Описание одной съедобной точки на карте. */
interface DotInfo {
  points: number;
  energizer: boolean;
  bob: Phaser.GameObjects.Bob;
}

/** Поворот спрайта Пакмана (текстуры нарисованы «вправо») под направление. */
const DIRECTION_ROTATION: Record<Direction, number> = {
  right: 0,
  down: Math.PI / 2,
  left: Math.PI,
  up: -Math.PI / 2,
  none: 0,
};

/**
 * Основная игровая сцена: загрузка JSON-карты, рендер лабиринта,
 * движение Пакмана и призраков по сетке, сбор точек,
 * режим Frightened и столкновения.
 *
 * Зависимости из Angular приходят через registry (см. PhaserGameComponent):
 *  - 'bridge'       — GameBridgeService для отправки счёта/статуса в UI;
 *  - 'maps'         — MapService, реестр карт и переход между уровнями;
 *  - 'levelId'      — идентификатор текущей карты (assets/maps/<levelId>.json);
 *  - 'startLevelId' — уровень, выбранный в меню (точка рестарта новой игры).
 */
export class GameScene extends Phaser.Scene {
  private bridge!: GameBridgeService;
  private maps!: MapService;
  private levelId = 'level-1';

  private levelMap!: LevelMap;
  private tileSize = 24;
  private cols = 0;
  private rows = 0;

  /** walkable[row][col] — true, если в тайл можно войти. */
  private walkable: boolean[][] = [];
  /**
   * Оставшиеся точки: ключ `${col},${row}` -> описание точки.
   * Рендер — два Blitter'а (точки и энерджайзеры): все бобы рисуются
   * одним батчем, поедание точки — bob.destroy() без перерисовки слоя.
   */
  private readonly dots = new Map<string, DotInfo>();
  private dotsBlitter?: Phaser.GameObjects.Blitter;
  private energizerBlitter?: Phaser.GameObjects.Blitter;
  private totalDots = 0;
  private dotsCollected = 0;
  private score = 0;
  private lives = INITIAL_LIVES;

  private player!: Phaser.GameObjects.Sprite;
  private playerStart = { x: 0, y: 0 };
  private currentDir: Direction = 'none';
  private nextDir: Direction = 'none';
  /** Скорость Пакмана, px/сек. */
  private readonly speed = 95;

  private readonly sounds = new SoundManager();

  private ghosts: Ghost[] = [];
  private ghostSpawns: Tile[] = [];
  /** Кэш ссылки на Blinky: Inky нужна его позиция каждый тик. */
  private blinky?: Ghost;

  private frightened = false;
  private ghostsEatenInChain = 0;
  private frightFlashEvent?: Phaser.Time.TimerEvent;
  private frightEndEvent?: Phaser.Time.TimerEvent;

  private paused = false;
  private finished = false;
  private dying = false;

  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasdKeys?: Record<string, Phaser.Input.Keyboard.Key>;
  private commandSub?: Subscription;
  private directionSub?: Subscription;

  /** Переиспользуемый контекст тика призраков (без покадровых аллокаций). */
  private readonly ghostCtx: GhostUpdateContext = {
    walkable: [],
    pacmanTile: { col: 0, row: 0 },
    pacmanDir: 'none',
    blinkyTile: { col: 0, row: 0 },
    frightened: false,
  };

  constructor() {
    super('GameScene');
  }

  init(): void {
    this.bridge = this.registry.get('bridge') as GameBridgeService;
    this.maps = this.registry.get('maps') as MapService;
    this.levelId = (this.registry.get('levelId') as string | undefined) ?? 'level-1';
  }

  preload(): void {
    this.load.json(this.levelId, `assets/maps/${this.levelId}.json`);
  }

  create(): void {
    this.levelMap = this.cache.json.get(this.levelId) as LevelMap;

    this.buildGrids();
    this.renderWalls();
    this.renderDots();
    this.createPacmanTextures();
    this.spawnPlayer();
    this.createGhostTextures();
    this.spawnGhosts();
    this.setupInput();
    this.setupCommands();
    void this.loadSoundPreference();

    this.paused = false;
    this.finished = false;
    this.dying = false;
    this.frightened = false;

    // Рестарт сцены бывает двух видов: новая игра (сброс счёта и жизней)
    // и переход на следующий уровень (сессия сохраняется).
    const keepSession = this.registry.get('keepSession') === true;
    this.registry.set('keepSession', false);
    if (!keepSession) {
      this.score = 0;
      this.lives = INITIAL_LIVES;
    }

    this.bridge.setScore(this.score);
    this.bridge.setLives(this.lives);
    this.bridge.setLevel(this.maps.indexOf(this.levelId) + 1);
    this.bridge.setStatus('playing');

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.commandSub?.unsubscribe();
      this.directionSub?.unsubscribe();
    });
  }

  override update(_time: number, delta: number): void {
    if (this.paused || this.finished || this.dying) {
      return;
    }

    this.pollKeyboard();
    this.movePlayer(delta);
    this.moveGhosts(delta);
    this.checkGhostCollisions();
  }

  // ---------- Парсинг карты ----------

  private buildGrids(): void {
    const { grid, tileSize } = this.levelMap;
    this.tileSize = tileSize;
    this.rows = grid.length;
    this.cols = grid[0]?.length ?? 0;

    if (this.rows === 0 || this.cols === 0) {
      throw new Error(`[GameScene] Пустая карта: ${this.levelId}`);
    }

    this.walkable = [];
    this.dots.clear();
    this.dotsCollected = 0;
    this.totalDots = 0;
    this.ghostSpawns = [];

    for (let row = 0; row < this.rows; row++) {
      const line = grid[row];
      if (line.length !== this.cols) {
        throw new Error(
          `[GameScene] Карта ${this.levelId} не прямоугольная: строка ${row} имеет длину ${line.length}, ожидалось ${this.cols}`,
        );
      }

      const walkRow: boolean[] = [];
      for (let col = 0; col < this.cols; col++) {
        const ch = line[col];
        walkRow.push(ch !== '#');

        if (ch === '.' || ch === 'o') {
          this.totalDots++;
        } else if (ch === 'P') {
          this.playerStart = this.tileCenter(col, row);
        } else if (ch === 'G') {
          this.ghostSpawns.push({ col, row });
        }
      }
      this.walkable.push(walkRow);
    }
  }

  // ---------- Рендер ----------

  private renderWalls(): void {
    const g = this.add.graphics();
    g.fillStyle(WALL_COLOR, 1);
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        if (this.levelMap.grid[row][col] === '#') {
          g.fillRoundedRect(
            col * this.tileSize + 1,
            row * this.tileSize + 1,
            this.tileSize - 2,
            this.tileSize - 2,
            4,
          );
        }
      }
    }
  }

  private renderDots(): void {
    this.createDotTextures();

    this.dotsBlitter = this.add.blitter(0, 0, 'tex-dot');
    this.dotsBlitter.setDepth(1);
    this.energizerBlitter = this.add.blitter(0, 0, 'tex-energizer');
    this.energizerBlitter.setDepth(1);

    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const ch = this.levelMap.grid[row][col];
        if (ch !== '.' && ch !== 'o') {
          continue;
        }
        const isEnergizer = ch === 'o';
        const center = this.tileCenter(col, row);
        // Bob ставится по верхнему левому углу фрейма: вычитаем половину
        // текстуры, чтобы точка оказалась ровно в центре коридора.
        const bob = isEnergizer
          ? this.energizerBlitter.create(center.x - 8, center.y - 8)
          : this.dotsBlitter.create(center.x - 4, center.y - 4);

        this.dots.set(this.dotKey(col, row), {
          points: isEnergizer ? DOT_SCORE * 5 : DOT_SCORE,
          energizer: isEnergizer,
          bob,
        });
      }
    }
  }

  /** Маленькие текстуры точки (8x8) и энерджайзера (16x16), один раз на игру. */
  private createDotTextures(): void {
    if (this.textures.exists('tex-dot')) {
      return;
    }
    let g = this.add.graphics();
    g.fillStyle(DOT_COLOR, 1);
    g.fillCircle(4, 4, 3);
    g.generateTexture('tex-dot', 8, 8);
    g.destroy();

    g = this.add.graphics();
    g.fillStyle(DOT_COLOR, 1);
    g.fillCircle(8, 8, 7);
    g.generateTexture('tex-energizer', 16, 16);
    g.destroy();
  }

  private spawnPlayer(): void {
    this.player = this.add.sprite(this.playerStart.x, this.playerStart.y, 'pac-0');
    this.player.setDepth(3);
    this.currentDir = 'none';
    this.nextDir = 'none';
  }

  /** Текстуры Пакмана: закрытый рот, полуоткрытый, открытый (смотрит вправо). */
  private createPacmanTextures(): void {
    this.makePacmanTexture('pac-0', 0);
    this.makePacmanTexture('pac-1', 0.28);
    this.makePacmanTexture('pac-2', 0.62);

    if (!this.anims.exists('pacman-move')) {
      this.anims.create({
        key: 'pacman-move',
        frames: [{ key: 'pac-2' }, { key: 'pac-1' }, { key: 'pac-0' }, { key: 'pac-1' }],
        frameRate: 14,
        repeat: -1,
      });
    }
  }

  private makePacmanTexture(key: string, mouthHalfAngle: number): void {
    const t = this.tileSize;
    const g = this.add.graphics();
    g.fillStyle(PLAYER_COLOR, 1);
    if (mouthHalfAngle < 0.01) {
      g.fillCircle(t / 2, t / 2, t * 0.42);
    } else {
      g.beginPath();
      g.slice(t / 2, t / 2, t * 0.42, mouthHalfAngle, Math.PI * 2 - mouthHalfAngle, false);
      g.fillPath();
    }
    g.generateTexture(key, t, t);
    g.destroy();
  }

  // ---------- Призраки ----------

  private createGhostTextures(): void {
    for (const [name, color] of Object.entries(GHOST_COLORS) as [GhostName, number][]) {
      this.makeGhostTexture(`ghost-${name}-1`, color, 0, 'normal');
      this.makeGhostTexture(`ghost-${name}-2`, color, 1, 'normal');
    }
    this.makeGhostTexture('ghost-fright-1', 0x2121de, 0, 'fright');
    this.makeGhostTexture('ghost-fright-2', 0x2121de, 1, 'fright');
    this.makeGhostTexture('ghost-flash-1', 0xffffff, 0, 'flash');
    this.makeGhostTexture('ghost-flash-2', 0xffffff, 1, 'flash');

    // «Глаза» для съеденного призрака.
    const g = this.add.graphics();
    this.drawEyes(g);
    g.generateTexture('ghost-eyes', this.tileSize, this.tileSize);
    g.destroy();
  }

  /**
   * Рисует текстуру призрака 24x24: полукруглая голова, тело,
   * зигзаг-«ножки» (два кадра) и лицо под режим.
   */
  private makeGhostTexture(
    key: string,
    bodyColor: number,
    frame: 0 | 1,
    face: 'normal' | 'fright' | 'flash',
  ): void {
    const t = this.tileSize;
    const g = this.add.graphics();

    g.fillStyle(bodyColor, 1);
    g.fillCircle(t / 2, t * 0.44, t * 0.36);

    const left = t * 0.14;
    const right = t * 0.86;
    const top = t * 0.44;
    const midY = frame === 0 ? t * 0.8 : t * 0.86;
    const peakY = frame === 0 ? t * 0.92 : t * 0.8;

    g.beginPath();
    g.moveTo(left, top);
    g.lineTo(right, top);
    g.lineTo(right, midY);
    const segments = 3;
    for (let i = 0; i < segments; i++) {
      const x1 = right - ((2 * i + 1) * (right - left)) / (2 * segments);
      const x2 = right - ((i + 1) * (right - left)) / segments;
      g.lineTo(x1, peakY);
      g.lineTo(x2, midY);
    }
    g.closePath();
    g.fillPath();

    if (face === 'normal') {
      this.drawEyes(g);
    } else {
      const faceColor = face === 'fright' ? 0xffc9c9 : 0xde2121;
      g.fillStyle(faceColor, 1);
      g.fillCircle(t * 0.36, t * 0.36, t * 0.07);
      g.fillCircle(t * 0.64, t * 0.36, t * 0.07);
      // «Рот» зигзагом.
      g.lineStyle(2, faceColor, 1);
      g.beginPath();
      const y = t * 0.66;
      const amp = t * 0.06;
      g.moveTo(t * 0.26, y);
      for (let i = 1; i <= 6; i++) {
        g.lineTo(t * 0.26 + (i * t * 0.48) / 6, y + (i % 2 === 1 ? -amp : 0));
      }
      g.strokePath();
    }

    g.generateTexture(key, t, t);
    g.destroy();
  }

  private drawEyes(g: Phaser.GameObjects.Graphics): void {
    const t = this.tileSize;
    g.fillStyle(0xffffff, 1);
    g.fillCircle(t * 0.36, t * 0.38, t * 0.12);
    g.fillCircle(t * 0.64, t * 0.38, t * 0.12);
    g.fillStyle(0x2233cc, 1);
    g.fillCircle(t * 0.38, t * 0.4, t * 0.06);
    g.fillCircle(t * 0.66, t * 0.4, t * 0.06);
  }

  private spawnGhosts(): void {
    this.ghosts = [];
    const corners: Tile[] = [
      { col: this.cols - 2, row: 1 }, // blinky — верхний правый
      { col: 1, row: 1 }, // pinky — верхний левый
      { col: this.cols - 2, row: this.rows - 2 }, // inky — нижний правый
      { col: 1, row: this.rows - 2 }, // clyde — нижний левый
    ];

    this.ghostSpawns.slice(0, GHOST_NAMES.length).forEach((spawn, i) => {
      const name = GHOST_NAMES[i];
      const ghost = new Ghost(this, name, spawn, corners[i], this.tileSize);
      if (name === 'blinky') {
        this.blinky = ghost;
      }
      this.ghosts.push(ghost);
    });
  }

  private moveGhosts(delta: number): void {
    // ctx переиспользуется между кадрами: аллокации в горячем цикле
    // провоцируют GC-паузы (микрофризы) на слабых устройствах.
    const ctx = this.ghostCtx;
    ctx.walkable = this.walkable;
    ctx.pacmanDir = this.currentDir;
    ctx.frightened = this.frightened;
    ctx.pacmanTile.col = Math.floor(this.player.x / this.tileSize);
    ctx.pacmanTile.row = Math.floor(this.player.y / this.tileSize);

    const blinky = this.blinky;
    if (blinky) {
      blinky.writeTile(ctx.blinkyTile);
    } else {
      ctx.blinkyTile.col = ctx.pacmanTile.col;
      ctx.blinkyTile.row = ctx.pacmanTile.row;
    }

    for (const ghost of this.ghosts) {
      ghost.updateGhost(delta, ctx);
    }
  }

  // ---------- Frightened ----------

  private startFrightened(): void {
    this.frightened = true;
    this.ghostsEatenInChain = 0;
    this.frightFlashEvent?.remove();
    this.frightEndEvent?.remove();
    this.sounds.playFrightened();

    for (const ghost of this.ghosts) {
      ghost.setFrightened(true);
    }

    this.frightFlashEvent = this.time.delayedCall(
      FRIGHTENED_MS - FRIGHTENED_FLASH_MS,
      () => {
        for (const ghost of this.ghosts) {
          ghost.setFlashing(true);
        }
      },
    );
    this.frightEndEvent = this.time.delayedCall(FRIGHTENED_MS, () => this.endFrightened());
  }

  private endFrightened(): void {
    this.frightened = false;
    this.frightFlashEvent?.remove();
    this.frightEndEvent?.remove();
    for (const ghost of this.ghosts) {
      ghost.setFrightened(false);
    }
  }

  // ---------- Столкновения ----------

  private checkGhostCollisions(): void {
    for (const ghost of this.ghosts) {
      if (ghost.mode === 'eaten') {
        continue;
      }
      const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, ghost.x, ghost.y);
      if (dist > this.tileSize * 0.55) {
        continue;
      }

      if (ghost.mode === 'frightened') {
        this.eatGhost(ghost);
      } else {
        this.onPacmanCaught();
        break;
      }
    }
  }

  private eatGhost(ghost: Ghost): void {
    // Серия 100 -> 200 -> 400 -> 800 за одного энерджайзера.
    const points = GHOST_BASE_SCORE * 2 ** this.ghostsEatenInChain;
    this.ghostsEatenInChain = Math.min(this.ghostsEatenInChain + 1, 3);
    this.score += points;
    this.bridge.addScore(points);
    this.bridge.notifyGhostEaten({ ghost: ghost.ghostName, points });
    this.sounds.playGhostEaten();
    ghost.eat();
  }

  private onPacmanCaught(): void {
    if (this.dying) {
      return;
    }
    this.dying = true;
    this.lives--;
    this.player.anims.stop();
    this.bridge.setLives(this.lives);
    this.bridge.notifyPacmanDied();
    this.sounds.playDeath();

    // Анимация смерти: Пакман сжимается и растворяется, призраки замирают.
    this.tweens.add({
      targets: this.player,
      scale: 0.05,
      alpha: 0.1,
      duration: DEATH_ANIMATION_MS,
      ease: 'Power2',
      onComplete: () => {
        this.player.setScale(1);
        this.player.setAlpha(1);
        if (this.lives > 0) {
          this.respawnAfterDeath();
        } else {
          this.gameOver();
        }
      },
    });
  }

  private respawnAfterDeath(): void {
    this.endFrightened();
    this.player.setPosition(this.playerStart.x, this.playerStart.y);
    this.currentDir = 'none';
    this.nextDir = 'none';
    for (const ghost of this.ghosts) {
      ghost.resetToSpawn();
    }
    this.dying = false;
  }

  private gameOver(): void {
    this.finished = true;
    this.endFrightened();
    this.bridge.setStatus('game-over');
    this.bridge.notifyGameOver(this.levelResult());
  }

  private levelResult(): LevelResult {
    return {
      levelId: this.levelId,
      score: this.score,
      dotsCollected: this.dotsCollected,
      totalDots: this.totalDots,
    };
  }

  // ---------- Движение Пакмана ----------

  private movePlayer(delta: number): void {
    // Защита от «туннелирования» через центр тайла при лагах (большой delta).
    const step = Math.min(this.speed * (delta / 1000), this.tileSize / 4);

    // Координаты считаем числами, без выделения объектов в горячем цикле.
    const tileCol = Math.floor(this.player.x / this.tileSize);
    const tileRow = Math.floor(this.player.y / this.tileSize);
    const centerX = (tileCol + 0.5) * this.tileSize;
    const centerY = (tileRow + 0.5) * this.tileSize;

    // Мгновенный разворот на 180° разрешён в любой точке коридора.
    if (this.nextDir !== 'none' && this.nextDir === OPPOSITE_DIRECTION[this.currentDir]) {
      this.currentDir = this.nextDir;
    }

    const nearCenter =
      Math.abs(this.player.x - centerX) <= step &&
      Math.abs(this.player.y - centerY) <= step;

    if (nearCenter) {
      // Привязка к сетке: повороты и сбор точек происходят только в центре тайла.
      this.player.setPosition(centerX, centerY);
      this.collectDot(tileCol, tileRow);

      if (this.nextDir !== 'none' && this.canEnter(tileCol, tileRow, this.nextDir)) {
        this.currentDir = this.nextDir;
      }
      if (!this.canEnter(tileCol, tileRow, this.currentDir)) {
        this.currentDir = 'none';
      }
    }

    const v = DIRECTION_VECTORS[this.currentDir];
    if (v.x !== 0) {
      this.player.x += v.x * step;
      this.player.y = centerY; // держим игрока ровно по оси коридора
    } else if (v.y !== 0) {
      this.player.y += v.y * step;
      this.player.x = centerX;
    }

    // Анимация рта: жуём только в движении, стоим — рот закрыт.
    if (this.currentDir === 'none') {
      this.player.anims.stop();
      this.player.setTexture('pac-0');
    } else {
      this.player.setRotation(DIRECTION_ROTATION[this.currentDir]);
      this.player.anims.play('pacman-move', true);
    }
  }

  // ---------- Ввод ----------

  private setupInput(): void {
    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.wasdKeys = this.input.keyboard.addKeys('W,A,S,D') as Record<
        string,
        Phaser.Input.Keyboard.Key
      >;
      // Разблокировка Web Audio по первому жесту (политика автоплея).
      this.input.keyboard.once('keydown', () => this.sounds.unlock());
    }
    // Сенсорное управление — экранный D-Pad (команды direction$ из Angular UI).
  }

  private pollKeyboard(): void {
    if (!this.cursors || !this.wasdKeys) {
      return;
    }
    if (this.cursors.left.isDown || this.wasdKeys['A'].isDown) {
      this.nextDir = 'left';
    } else if (this.cursors.right.isDown || this.wasdKeys['D'].isDown) {
      this.nextDir = 'right';
    } else if (this.cursors.up.isDown || this.wasdKeys['W'].isDown) {
      this.nextDir = 'up';
    } else if (this.cursors.down.isDown || this.wasdKeys['S'].isDown) {
      this.nextDir = 'down';
    }
  }

  // ---------- Звук ----------

  private async loadSoundPreference(): Promise<void> {
    const { value } = await Preferences.get({ key: MUTED_KEY });
    // По умолчанию звук выключен — включается кнопкой в HUD.
    const muted = value === null ? true : value === 'true';
    this.sounds.setMuted(muted);
    this.bridge.setMuted(muted);
  }

  private async toggleSound(): Promise<void> {
    // Команда приходит синхронно из клика по HUD — это жест пользователя,
    // поэтому здесь разрешено будить AudioContext (политика автоплея).
    this.sounds.unlock();
    const muted = !this.sounds.isMuted;
    this.sounds.setMuted(muted);
    this.bridge.setMuted(muted);
    await Preferences.set({ key: MUTED_KEY, value: String(muted) });
  }

  // ---------- Команды из Angular UI ----------

  private setupCommands(): void {
    this.commandSub = this.bridge.command$.subscribe((command) => {
      // Любая команда из UI — следствие клика: заодно будим AudioContext.
      this.sounds.unlock();
      switch (command) {
        case 'pause':
          if (!this.finished) {
            this.paused = true;
            this.player.anims.pause();
            this.bridge.setStatus('paused');
          }
          break;
        case 'resume':
          this.paused = false;
          this.player.anims.resume();
          this.bridge.setStatus('playing');
          break;
        case 'restart':
          // Новая игра: с первого выбранного в меню уровня, со сбросом сессии.
          this.registry.set(
            'levelId',
            (this.registry.get('startLevelId') as string | undefined) ?? 'level-1',
          );
          this.registry.set('keepSession', false);
          this.scene.restart();
          break;
        case 'toggle-sound':
          void this.toggleSound();
          break;
      }
    });

    // Виртуальный D-Pad из Angular UI. Нажатие — пользовательский жест,
    // заодно будим AudioContext (политика автоплея).
    this.directionSub = this.bridge.direction$.subscribe((direction) => {
      this.sounds.unlock();
      this.nextDir = direction;
    });
  }

  // ---------- Сбор точек ----------

  private collectDot(col: number, row: number): void {
    const key = this.dotKey(col, row);
    const dot = this.dots.get(key);
    if (!dot) {
      return;
    }

    this.dots.delete(key);
    // Убираем только этот боб — слой не перерисовывается вообще.
    dot.bob.destroy();
    this.dotsCollected++;
    this.score += dot.points;
    this.bridge.addScore(dot.points);
    this.sounds.playWaka();

    if (dot.energizer) {
      this.sounds.playEnergizer();
      this.startFrightened();
    }

    if (this.dotsCollected === this.totalDots) {
      this.completeLevel();
    }
  }

  /** Последняя точка собрана: пауза и либо следующий уровень, либо победа. */
  private completeLevel(): void {
    this.finished = true;
    this.currentDir = 'none';
    this.player.anims.stop();
    this.endFrightened();

    const result = this.levelResult();
    this.bridge.notifyLevelComplete(result);
    this.sounds.playLevelClear();

    const nextLevelId = this.maps.nextLevelId(this.levelId);
    if (nextLevelId === null) {
      // Карты закончились — победа, счёт уходит на сохранение в UI.
      this.bridge.setStatus('game-won');
      this.bridge.notifyGameWon(result);
      return;
    }

    this.bridge.setStatus('level-complete');
    void this.maps.unlockThrough(this.maps.indexOf(nextLevelId));
    this.time.delayedCall(LEVEL_COMPLETE_PAUSE_MS, () => {
      this.registry.set('levelId', nextLevelId);
      this.registry.set('keepSession', true);
      this.scene.restart();
    });
  }

  // ---------- Утилиты сетки ----------

  private tileCenter(col: number, row: number): { x: number; y: number } {
    return {
      x: (col + 0.5) * this.tileSize,
      y: (row + 0.5) * this.tileSize,
    };
  }

  private canEnter(col: number, row: number, dir: Direction): boolean {
    if (dir === 'none') {
      return false;
    }
    const v = DIRECTION_VECTORS[dir];
    const targetCol = col + v.x;
    const targetRow = row + v.y;
    return (
      targetCol >= 0 &&
      targetCol < this.cols &&
      targetRow >= 0 &&
      targetRow < this.rows &&
      this.walkable[targetRow][targetCol]
    );
  }

  private dotKey(col: number, row: number): string {
    return `${col},${row}`;
  }
}
