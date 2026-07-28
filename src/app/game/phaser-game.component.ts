import {
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import Phaser from 'phaser';
import { GameBridgeService } from '../core/services/game-bridge.service';
import { MapService } from '../core/services/map.service';
import { GameScene } from './scenes/game.scene';

/** Логическая ширина/высота канваса: 19 x 21 тайлов по 24px. */
const GAME_WIDTH = 19 * 24;
const GAME_HEIGHT = 21 * 24;

/**
 * Angular-обёртка над Phaser.Game.
 *
 * Игра создаётся вне зоны Angular (`runOutsideAngular`), чтобы игровой цикл
 * (requestAnimationFrame, ~60 тиков/сек) не дёргал change detection.
 * Обратная связь с UI идёт через GameBridgeService (см. registry 'bridge').
 *
 * Стартовый уровень берётся из query-параметра роута: /game?level=1
 * (индекс 0-based, по умолчанию 0 — первый уровень).
 */
@Component({
  selector: 'app-phaser-game',
  standalone: true,
  template: `<div #host class="game-host"></div>`,
  styles: `
    /* Хост — flex-элемент страницы игры: без явной высоты контейнер
       схлопывается, и Scale.FIT считает размер канваса неправильно. */
    :host {
      display: flex;
      flex: 1 1 auto;
      min-height: 0;
      width: 100%;
      overflow: hidden;
    }
    .game-host {
      flex: 1;
      height: 100%;
      min-height: 0;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .game-host canvas {
      border-radius: 8px;
    }
  `,
})
export class PhaserGameComponent implements OnInit, OnDestroy {
  private readonly zone = inject(NgZone);
  private readonly bridge = inject(GameBridgeService);
  private readonly maps = inject(MapService);
  private readonly route = inject(ActivatedRoute);

  @ViewChild('host', { static: true })
  private hostRef!: ElementRef<HTMLDivElement>;

  private game?: Phaser.Game;

  ngOnInit(): void {
    const levelParam = Number(this.route.snapshot.queryParamMap.get('level'));
    const startLevelId = this.maps.levelIdAt(
      Number.isFinite(levelParam) ? levelParam : 0,
    );

    this.zone.runOutsideAngular(() => {
      this.game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: this.hostRef.nativeElement,
        backgroundColor: '#0a0a1a',
        scale: {
          mode: Phaser.Scale.FIT,
          autoCenter: Phaser.Scale.CENTER_BOTH,
          // Целые пиксели: убирает «дрожание» карты на дробных размерах контейнера.
          autoRound: true,
          width: GAME_WIDTH,
          height: GAME_HEIGHT,
        },
        scene: [GameScene],
        // preBoot выполняется до старта сцен — безопасное место,
        // чтобы передать зависимости Angular внутрь движка.
        callbacks: {
          preBoot: (game) => {
            game.registry.set('bridge', this.bridge);
            game.registry.set('maps', this.maps);
            game.registry.set('startLevelId', startLevelId);
            game.registry.set('levelId', startLevelId);
          },
        },
      });
    });
  }

  ngOnDestroy(): void {
    this.game?.destroy(true);
    this.game = undefined;
  }
}
