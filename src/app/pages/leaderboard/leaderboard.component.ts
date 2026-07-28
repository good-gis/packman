import { Component, OnInit, inject } from '@angular/core';
import { AsyncPipe, DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { StorageService } from '../../core/services/storage.service';

@Component({
  selector: 'app-leaderboard',
  standalone: true,
  imports: [AsyncPipe, DatePipe, RouterLink],
  template: `
    <main class="leaderboard">
      <header class="header">
        <button class="back" routerLink="/">← Меню</button>
        <h1>Рейтинг</h1>
        <span class="spacer"></span>
      </header>

      <section class="high-score">
        Рекорд устройства:
        <strong>{{ storage.highScore$ | async }}</strong>
      </section>

      @if (storage.leaderboard$ | async; as entries) {
        @if (entries.length === 0) {
          <p class="empty">Пока пусто — сыграйте первую партию!</p>
        } @else {
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Игрок</th>
                <th>Очки</th>
                <th>Уровень</th>
                <th>Дата</th>
              </tr>
            </thead>
            <tbody>
              @for (entry of entries; track entry.playedAt; let i = $index) {
                <tr [class.top]="i === 0">
                  <td>{{ i + 1 }}</td>
                  <td>{{ entry.name }}</td>
                  <td>{{ entry.score }}</td>
                  <td>{{ entry.levelId }}</td>
                  <td>{{ entry.playedAt | date: 'dd.MM.yy HH:mm' }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      }
    </main>
  `,
  styles: `
    .leaderboard {
      max-width: 560px;
      margin: 0 auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .header h1 {
      margin: 0;
      color: #ffd54a;
      font-size: 28px;
      letter-spacing: 4px;
    }
    .back {
      background: transparent;
      padding: 8px 12px;
    }
    .spacer {
      width: 76px;
    }
    .high-score {
      text-align: center;
      font-size: 18px;
    }
    .high-score strong {
      color: #ffd54a;
      font-size: 24px;
    }
    .empty {
      text-align: center;
      opacity: 0.7;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 15px;
    }
    th,
    td {
      padding: 8px 6px;
      text-align: left;
      border-bottom: 1px solid rgba(255, 255, 255, 0.12);
    }
    th {
      color: #8ea0ff;
      font-weight: 600;
    }
    tr.top td {
      color: #ffd54a;
      font-weight: 600;
    }
  `,
})
export class LeaderboardComponent implements OnInit {
  protected readonly storage = inject(StorageService);

  ngOnInit(): void {
    // Подстраховка на случай прямого захода по ссылке: поднимаем данные из хранилища.
    void this.storage.init();
  }
}
