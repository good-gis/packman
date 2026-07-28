import { Injectable } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import { BehaviorSubject } from 'rxjs';

/** Одна запись в локальном рейтинге. */
export interface ScoreEntry {
  name: string;
  score: number;
  levelId: string;
  /** ISO-дата окончания партии. */
  playedAt: string;
}

/** Итог сохранения результата партии. */
export interface SaveOutcome {
  isNewHighScore: boolean;
  /** Место в топ-10 (1-based) или null, если результат не вошёл в рейтинг. */
  rank: number | null;
}

const HIGH_SCORE_KEY = 'packman:high-score';
const LEADERBOARD_KEY = 'packman:leaderboard';
const PLAYER_NAME_KEY = 'packman:player-name';
const MAX_ENTRIES = 10;
const DEFAULT_PLAYER_NAME = 'Игрок';

/**
 * Офлайн-хранилище: рекорд устройства и локальный топ-10.
 *
 * Бэкенд — @capacitor/preferences: на Android данные лежат в SharedPreferences,
 * в браузере (dev-режим) — в localStorage. Сети не требуется ни там, ни там.
 * Поверх async-API сервис держит BehaviorSubject'ы, чтобы UI обновлялся реактивно;
 * актуальное состояние поднимается вызовом {@link init} на старте приложения.
 */
@Injectable({ providedIn: 'root' })
export class StorageService {
  private readonly leaderboardSubject = new BehaviorSubject<ScoreEntry[]>([]);
  readonly leaderboard$ = this.leaderboardSubject.asObservable();

  private readonly highScoreSubject = new BehaviorSubject<number>(0);
  readonly highScore$ = this.highScoreSubject.asObservable();

  /** Поднять сохранённые данные в реактивные потоки (вызывается при старте приложения). */
  async init(): Promise<void> {
    const [entries, highScore] = await Promise.all([
      this.readLeaderboard(),
      this.readHighScore(),
    ]);
    this.leaderboardSubject.next(entries);
    this.highScoreSubject.next(highScore);
  }

  async getLeaderboard(): Promise<ScoreEntry[]> {
    return this.readLeaderboard();
  }

  async getHighScore(): Promise<number> {
    return this.readHighScore();
  }

  async getPlayerName(): Promise<string> {
    const { value } = await Preferences.get({ key: PLAYER_NAME_KEY });
    return value ?? DEFAULT_PLAYER_NAME;
  }

  /**
   * Сохранить результат партии: обновляет рекорд (если побит),
   * вставляет запись в топ-10 и запоминает имя игрока.
   */
  async saveResult(name: string, score: number, levelId: string): Promise<SaveOutcome> {
    const playerName = name.trim() || DEFAULT_PLAYER_NAME;
    await Preferences.set({ key: PLAYER_NAME_KEY, value: playerName });

    const entry: ScoreEntry = {
      name: playerName,
      score,
      levelId,
      playedAt: new Date().toISOString(),
    };

    const entries = await this.readLeaderboard();
    const next = [...entries, entry]
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_ENTRIES);
    await Preferences.set({ key: LEADERBOARD_KEY, value: JSON.stringify(next) });

    const previousHigh = await this.readHighScore();
    const isNewHighScore = score > previousHigh;
    if (isNewHighScore) {
      await Preferences.set({ key: HIGH_SCORE_KEY, value: String(score) });
    }

    this.leaderboardSubject.next(next);
    this.highScoreSubject.next(Math.max(previousHigh, score));

    const rank = next.indexOf(entry);
    return { isNewHighScore, rank: rank === -1 ? null : rank + 1 };
  }

  /** Полный сброс прогресса (для будущего экрана настроек). */
  async clearAll(): Promise<void> {
    await Promise.all([
      Preferences.remove({ key: HIGH_SCORE_KEY }),
      Preferences.remove({ key: LEADERBOARD_KEY }),
    ]);
    this.leaderboardSubject.next([]);
    this.highScoreSubject.next(0);
  }

  private async readHighScore(): Promise<number> {
    const { value } = await Preferences.get({ key: HIGH_SCORE_KEY });
    const parsed = value === null ? 0 : Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  private async readLeaderboard(): Promise<ScoreEntry[]> {
    const { value } = await Preferences.get({ key: LEADERBOARD_KEY });
    if (value === null) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(value);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.filter(isScoreEntry);
    } catch {
      return [];
    }
  }
}

/** Защита от повреждённых данных в хранилище. */
function isScoreEntry(value: unknown): value is ScoreEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    typeof entry['name'] === 'string' &&
    typeof entry['score'] === 'number' &&
    typeof entry['levelId'] === 'string' &&
    typeof entry['playedAt'] === 'string'
  );
}
