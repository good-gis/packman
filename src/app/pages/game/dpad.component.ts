import { Component, inject } from '@angular/core';
import {
  DirectionCommand,
  GameBridgeService,
} from '../../core/services/game-bridge.service';

/**
 * Виртуальный D-Pad для сенсорных экранов: отдельная зона под картой
 * (не оверлей), поэтому не перекрывает лабиринт.
 * Основной способ управления на тач-устройствах.
 */
@Component({
  selector: 'app-dpad',
  standalone: true,
  template: `
    <div class="dpad" aria-label="Экранные стрелки">
      <button class="up" (pointerdown)="press('up', $event)" aria-label="Вверх">▲</button>
      <button class="left" (pointerdown)="press('left', $event)" aria-label="Влево">◀</button>
      <button class="right" (pointerdown)="press('right', $event)" aria-label="Вправо">▶</button>
      <button class="down" (pointerdown)="press('down', $event)" aria-label="Вниз">▼</button>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .dpad {
      /* Своя зона под картой (не оверлей): не перекрывает лабиринт. */
      margin: 4px auto 0;
      padding-bottom: env(safe-area-inset-bottom);
      display: grid;
      grid-template-areas:
        '. up .'
        'left . right'
        '. down .';
      gap: 10px;
      opacity: 0.65;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    .dpad button {
      width: 76px;
      height: 76px;
      border-radius: 50%;
      padding: 0;
      font-size: 30px;
      line-height: 1;
      background: #1a2db0;
      color: #fff;
      border: 2px solid rgba(255, 255, 255, 0.5);
    }
    .dpad button:active {
      background: #3d55e0;
    }
    .up {
      grid-area: up;
    }
    .left {
      grid-area: left;
    }
    .right {
      grid-area: right;
    }
    .down {
      grid-area: down;
    }
  `,
})
export class DpadComponent {
  private readonly bridge = inject(GameBridgeService);

  protected press(direction: DirectionCommand, event: PointerEvent): void {
    event.preventDefault();
    this.bridge.sendDirection(direction);
  }
}
