import { Injectable, NgZone, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';

/** Команды из Angular UI в игровой движок (Phaser). */
export type GameCommand = 'pause' | 'resume' | 'restart' | 'toggle-sound';

/** Направление с виртуального D-Pad. */
export type DirectionCommand = 'up' | 'down' | 'left' | 'right';

/** Жизненный цикл игровой сессии. */
export type GameStatus =
  | 'idle'
  | 'playing'
  | 'paused'
  | 'level-complete'
  | 'game-over'
  | 'game-won';

/** Результат завершённого уровня / проигранной партии. */
export interface LevelResult {
  levelId: string;
  score: number;
  dotsCollected: number;
  totalDots: number;
}

/** Событие: Пакман съел испуганного призрака. */
export interface GhostEatenEvent {
  ghost: string;
  points: number;
}

/** Интервал пакетной отправки счёта в UI, мс. */
const SCORE_FLUSH_MS = 120;

/**
 * Мост между Angular (UI) и Phaser (движок).
 *
 * UI -> Phaser: команды через {@link command$} (пауза, рестарт).
 * Phaser -> UI: счёт, статус и события конца игры. Все эмиты из движка
 * оборачиваются в `NgZone.run`, т.к. Phaser работает вне зоны Angular,
 * иначе `async`-pipe в шаблонах не обновится.
 */
@Injectable({ providedIn: 'root' })
export class GameBridgeService implements OnDestroy {
  private readonly zone = inject(NgZone);

  // ---- Phaser -> UI (состояние) ----

  private readonly scoreSubject = new BehaviorSubject<number>(0);
  readonly score$ = this.scoreSubject.asObservable();

  /** Накопленные, но ещё не отправленные в UI очки (троттлинг). */
  private pendingScore = 0;
  private scoreFlushTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly statusSubject = new BehaviorSubject<GameStatus>('idle');
  readonly status$ = this.statusSubject.asObservable();

  private readonly livesSubject = new BehaviorSubject<number>(3);
  readonly lives$ = this.livesSubject.asObservable();

  /** Номер текущего уровня для HUD (1-based). */
  private readonly levelSubject = new BehaviorSubject<number>(1);
  readonly level$ = this.levelSubject.asObservable();

  /** Звук выключен? По умолчанию — выключен, включается кнопкой в HUD. */
  private readonly mutedSubject = new BehaviorSubject<boolean>(true);
  readonly muted$ = this.mutedSubject.asObservable();

  // ---- Phaser -> UI (события) ----

  private readonly levelCompleteSubject = new Subject<LevelResult>();
  readonly levelComplete$ = this.levelCompleteSubject.asObservable();

  private readonly gameOverSubject = new Subject<LevelResult>();
  readonly gameOver$ = this.gameOverSubject.asObservable();

  private readonly gameWonSubject = new Subject<LevelResult>();
  readonly gameWon$ = this.gameWonSubject.asObservable();

  private readonly ghostEatenSubject = new Subject<GhostEatenEvent>();
  readonly ghostEaten$ = this.ghostEatenSubject.asObservable();

  private readonly pacmanDiedSubject = new Subject<void>();
  readonly pacmanDied$ = this.pacmanDiedSubject.asObservable();

  // ---- UI -> Phaser ----

  private readonly commandSubject = new Subject<GameCommand>();
  readonly command$ = this.commandSubject.asObservable();

  private readonly directionSubject = new Subject<DirectionCommand>();
  readonly direction$ = this.directionSubject.asObservable();

  // ==== API для UI ====

  sendCommand(command: GameCommand): void {
    this.commandSubject.next(command);
  }

  /** Направление с экранного D-Pad (UI -> Phaser). */
  sendDirection(direction: DirectionCommand): void {
    this.directionSubject.next(direction);
  }

  // ==== API для Phaser (вызывается вне зоны Angular) ====

  /**
   * Накопление очков с троттлингом: эмит в UI не чаще, чем раз
   * в SCORE_FLUSH_MS — иначе change detection на каждую точку
   * провоцирует микрофризы во время серий поедания.
   */
  addScore(points: number): void {
    this.pendingScore += points;
    if (this.scoreFlushTimer !== null) {
      return;
    }
    this.scoreFlushTimer = setTimeout(() => {
      this.scoreFlushTimer = null;
      this.flushScore();
    }, SCORE_FLUSH_MS);
  }

  /** Абсолютная установка счёта (при переходе между уровнями счёт сохраняется). */
  setScore(score: number): void {
    this.cancelScoreFlush();
    this.zone.run(() => this.scoreSubject.next(score));
  }

  resetScore(): void {
    this.setScore(0);
  }

  private flushScore(): void {
    if (this.pendingScore === 0) {
      return;
    }
    const total = this.scoreSubject.value + this.pendingScore;
    this.pendingScore = 0;
    this.zone.run(() => this.scoreSubject.next(total));
  }

  private cancelScoreFlush(): void {
    if (this.scoreFlushTimer !== null) {
      clearTimeout(this.scoreFlushTimer);
      this.scoreFlushTimer = null;
    }
    this.pendingScore = 0;
  }

  setLives(lives: number): void {
    this.zone.run(() => this.livesSubject.next(lives));
  }

  setLevel(level: number): void {
    this.zone.run(() => this.levelSubject.next(level));
  }

  setMuted(muted: boolean): void {
    this.zone.run(() => this.mutedSubject.next(muted));
  }

  setStatus(status: GameStatus): void {
    this.zone.run(() => this.statusSubject.next(status));
  }

  notifyLevelComplete(result: LevelResult): void {
    this.zone.run(() => this.levelCompleteSubject.next(result));
  }

  notifyGameOver(result: LevelResult): void {
    this.zone.run(() => this.gameOverSubject.next(result));
  }

  notifyGameWon(result: LevelResult): void {
    this.zone.run(() => this.gameWonSubject.next(result));
  }

  notifyGhostEaten(event: GhostEatenEvent): void {
    this.zone.run(() => this.ghostEatenSubject.next(event));
  }

  notifyPacmanDied(): void {
    this.zone.run(() => this.pacmanDiedSubject.next());
  }

  ngOnDestroy(): void {
    this.cancelScoreFlush();
    this.scoreSubject.complete();
    this.statusSubject.complete();
    this.livesSubject.complete();
    this.levelSubject.complete();
    this.mutedSubject.complete();
    this.levelCompleteSubject.complete();
    this.gameOverSubject.complete();
    this.gameWonSubject.complete();
    this.ghostEatenSubject.complete();
    this.pacmanDiedSubject.complete();
    this.commandSubject.complete();
    this.directionSubject.complete();
  }
}
