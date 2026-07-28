import { Component, OnInit, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import {
  GameBridgeService,
  LevelResult,
} from '../../core/services/game-bridge.service';
import { StorageService } from '../../core/services/storage.service';
import { PhaserGameComponent } from '../../game/phaser-game.component';
import { DpadComponent } from './dpad.component';

@Component({
  selector: 'app-game-page',
  standalone: true,
  imports: [AsyncPipe, FormsModule, RouterLink, PhaserGameComponent, DpadComponent],
  template: `
    <div class="game-page">
      <header class="hud">
        <button class="back" routerLink="/" aria-label="В меню">←</button>
        <div class="lives" title="Жизни">
          @for (life of livesList$ | async; track $index) {
            <span class="life"></span>
          }
        </div>
        <div class="score">Счёт: {{ bridge.score$ | async }}</div>
        <div class="level">Ур. {{ bridge.level$ | async }}</div>
        <div class="controls">
          <button
            class="icon-btn"
            (click)="bridge.sendCommand('toggle-sound')"
            [attr.aria-label]="(bridge.muted$ | async) ? 'Включить звук' : 'Выключить звук'"
          >
            {{ (bridge.muted$ | async) ? '🔇' : '🔊' }}
          </button>
          @if (bridge.status$ | async; as status) {
            @if (status === 'playing') {
              <button
                class="icon-btn"
                (click)="bridge.sendCommand('pause')"
                aria-label="Пауза"
              >⏸</button>
            } @else if (status === 'paused') {
              <button
                class="icon-btn"
                (click)="bridge.sendCommand('resume')"
                aria-label="Продолжить"
              >▶</button>
            }
          }
        </div>
      </header>

      @if (bridge.status$ | async; as status) {
        @if (status === 'level-complete') {
          <div class="banner">Уровень пройден! Загружаем следующий…</div>
        }

        @if (status === 'game-over' || status === 'game-won') {
          <div class="finish-panel">
            <div class="finish-title" [class.won]="status === 'game-won'">
              {{ status === 'game-won' ? 'You Win!' : 'Game Over' }}
            </div>
            @if (!saved) {
              <div class="save-row">
                <input
                  [(ngModel)]="playerName"
                  maxlength="16"
                  placeholder="Ваше имя"
                  aria-label="Имя игрока"
                />
                <button (click)="saveResult()">Сохранить</button>
              </div>
            } @else {
              <div class="save-message">{{ saveMessage }}</div>
              <button routerLink="/leaderboard">К рейтингу</button>
            }
            <div class="finish-actions">
              <button class="restart" (click)="bridge.sendCommand('restart')">
                Новая игра
              </button>
              <button class="to-menu" routerLink="/">В меню</button>
            </div>
          </div>
        }
      }

      <app-phaser-game />
      <app-dpad />
    </div>
  `,
  styles: `
    .game-page {
      position: relative;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 8px;
    }
    .hud {
      width: 100%;
      max-width: 480px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      row-gap: 4px;
    }
    .hud .back {
      background: transparent;
      padding: 6px 10px;
      font-size: 18px;
    }
    .lives {
      display: flex;
      gap: 3px;
      min-width: 44px;
    }
    .life {
      width: 12px;
      height: 12px;
      background: #ffd54a;
      border-radius: 50%;
      clip-path: polygon(
        0 0,
        100% 0,
        100% 30%,
        55% 50%,
        100% 70%,
        100% 100%,
        0 100%
      );
    }
    .score {
      font-size: 16px;
      font-weight: 600;
      color: #ffd54a;
    }
    .level {
      font-size: 13px;
      color: #8ea0ff;
      text-align: center;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 6px;
      /* Резервируем место под обе кнопки: исчезновение ⏸ не дёргает вёрстку. */
      min-width: 86px;
      justify-content: flex-end;
    }
    .icon-btn {
      width: 40px;
      height: 40px;
      padding: 0;
      font-size: 16px;
      line-height: 1;
      background: transparent;
      border: 1px solid rgba(255, 255, 255, 0.3);
      border-radius: 8px;
    }
    .banner {
      /* Оверлей: не участвует в потоке и не меняет размер контейнера канваса. */
      position: absolute;
      top: 56px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 5;
      padding: 6px 14px;
      border-radius: 8px;
      background: rgba(10, 10, 26, 0.85);
      color: #7cfc00;
      font-size: 18px;
      font-weight: 600;
      white-space: nowrap;
    }
    .finish-panel {
      /* Оверлей поверх карты: появление панели не сдвигает канвас. */
      position: absolute;
      top: 56px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 6;
      width: calc(100% - 32px);
      max-width: 420px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      padding: 12px;
      border: 1px solid rgba(255, 213, 74, 0.4);
      border-radius: 10px;
      background: rgba(10, 10, 26, 0.94);
    }
    .finish-title {
      color: #ff5252;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: 2px;
    }
    .finish-title.won {
      color: #7cfc00;
    }
    .save-row {
      display: flex;
      gap: 8px;
    }
    .save-row input {
      font: inherit;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.25);
      background: #0a0a1a;
      color: #fff;
      width: 160px;
    }
    .save-row button,
    .finish-actions button {
      padding: 8px 16px;
      font-size: 14px;
    }
    .save-message {
      color: #ffd54a;
      font-weight: 600;
    }
    .finish-actions {
      display: flex;
      gap: 8px;
    }
    .to-menu {
      background: transparent;
      border: 1px solid rgba(255, 255, 255, 0.3);
    }
  `,
})
export class GamePageComponent implements OnInit {
  protected readonly bridge = inject(GameBridgeService);
  private readonly storage = inject(StorageService);

  /** Массив длиной = число жизней (для @for иконок в HUD). */
  protected readonly livesList$ = this.bridge.lives$.pipe(
    map((lives) => Array.from({ length: Math.max(lives, 0) })),
  );

  protected playerName = '';
  protected saved = false;
  protected saveMessage = '';

  private lastResult?: LevelResult;

  constructor() {
    // Сохранять результат предлагаем только при завершении всей игры.
    this.bridge.gameOver$
      .pipe(takeUntilDestroyed())
      .subscribe((result) => this.onGameFinished(result));
    this.bridge.gameWon$
      .pipe(takeUntilDestroyed())
      .subscribe((result) => this.onGameFinished(result));
    this.bridge.status$
      .pipe(takeUntilDestroyed())
      .subscribe((status) => {
        if (status === 'playing') {
          this.saved = false;
          this.saveMessage = '';
        }
      });
  }

  ngOnInit(): void {
    void this.storage.getPlayerName().then((name) => (this.playerName = name));
  }

  protected async saveResult(): Promise<void> {
    const score = this.lastResult?.score ?? 0;
    const levelId = this.lastResult?.levelId ?? 'level-1';
    const outcome = await this.storage.saveResult(this.playerName, score, levelId);

    this.saved = true;
    this.saveMessage = outcome.isNewHighScore
      ? `Новый рекорд: ${score}!`
      : outcome.rank !== null
        ? `Вы в топ-10 — место ${outcome.rank}`
        : `Результат ${score} сохранён`;
  }

  private onGameFinished(result: LevelResult): void {
    this.lastResult = result;
    this.saved = false;
    this.saveMessage = '';
  }
}
