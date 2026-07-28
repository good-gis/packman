import { Component, OnInit, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MapService } from '../../core/services/map.service';

@Component({
  selector: 'app-menu',
  standalone: true,
  imports: [AsyncPipe, RouterLink],
  template: `
    <main class="menu">
      <h1 class="logo">PACKMAN</h1>

      <nav class="actions">
        <button routerLink="/game" [queryParams]="{ level: 0 }">Играть</button>
        <button routerLink="/leaderboard">Рейтинг</button>
      </nav>

      @if (maps.unlocked$ | async; as unlocked) {
        <section class="level-select">
          <h2>Выбор уровня</h2>
          <div class="levels">
            @for (level of maps.levels; track level.id; let i = $index) {
              <button
                class="level-btn"
                [disabled]="i > unlocked"
                [routerLink]="i <= unlocked ? ['/game'] : null"
                [queryParams]="{ level: i }"
              >
                {{ i + 1 }}. {{ level.name }}
                @if (i > unlocked) {
                  <span>🔒</span>
                }
              </button>
            }
          </div>
        </section>
      }
    </main>
  `,
  styles: `
    .menu {
      min-height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 28px;
      padding: 24px;
    }
    .logo {
      margin: 0;
      font-size: 48px;
      letter-spacing: 8px;
      color: #ffd54a;
      text-shadow: 0 0 24px rgba(255, 213, 74, 0.4);
    }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 12px;
      width: 220px;
    }
    .level-select {
      text-align: center;
    }
    .level-select h2 {
      font-size: 16px;
      color: #8ea0ff;
      letter-spacing: 2px;
      margin: 0 0 10px;
    }
    .levels {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .level-btn {
      padding: 10px 20px;
      font-size: 14px;
      background: #141f6e;
    }
    .level-btn span {
      margin-left: 6px;
    }
  `,
})
export class MenuComponent implements OnInit {
  protected readonly maps = inject(MapService);

  ngOnInit(): void {
    // Подстраховка на случай прямого захода: поднимаем прогресс уровней.
    void this.maps.init();
  }
}
