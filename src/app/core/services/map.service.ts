import { Injectable } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import { BehaviorSubject } from 'rxjs';

/** Описание одного уровня (карта лежит в assets/maps/<id>.json). */
export interface LevelInfo {
  id: string;
  name: string;
}

const UNLOCKED_KEY = 'packman:unlocked-level';

/**
 * Реестр карт и прогресс их открытия.
 *
 * Индекс максимального открытого уровня хранится офлайн в Capacitor Preferences;
 * GameScene получает экземпляр сервиса через registry ('maps') и спрашивает
 * следующую карту через {@link nextLevelId}.
 */
@Injectable({ providedIn: 'root' })
export class MapService {
  readonly levels: readonly LevelInfo[] = [
    { id: 'level-1', name: 'Классика' },
    { id: 'level-2', name: 'Лабиринт' },
    { id: 'level-3', name: 'Кольца' },
  ];

  private readonly unlockedSubject = new BehaviorSubject<number>(0);
  /** Индекс максимального открытого уровня (0-based). */
  readonly unlocked$ = this.unlockedSubject.asObservable();

  /** Поднять сохранённый прогресс (вызывается при старте приложения). */
  async init(): Promise<void> {
    const { value } = await Preferences.get({ key: UNLOCKED_KEY });
    const parsed = value === null ? 0 : Number(value);
    this.unlockedSubject.next(
      Number.isFinite(parsed) ? this.clamp(Math.round(parsed)) : 0,
    );
  }

  get count(): number {
    return this.levels.length;
  }

  levelIdAt(index: number): string {
    return this.levels[this.clamp(index)].id;
  }

  levelNameAt(index: number): string {
    return this.levels[this.clamp(index)].name;
  }

  indexOf(levelId: string): number {
    const index = this.levels.findIndex((level) => level.id === levelId);
    return index === -1 ? 0 : index;
  }

  /** Следующая карта после currentId или null, если уровни закончились. */
  nextLevelId(currentId: string): string | null {
    const index = this.indexOf(currentId);
    return index + 1 < this.levels.length ? this.levels[index + 1].id : null;
  }

  /** Открыть уровень с указанным индексом (вызывается после прохождения предыдущего). */
  async unlockThrough(index: number): Promise<void> {
    const clamped = this.clamp(index);
    if (clamped > this.unlockedSubject.value) {
      this.unlockedSubject.next(clamped);
      await Preferences.set({ key: UNLOCKED_KEY, value: String(clamped) });
    }
  }

  private clamp(index: number): number {
    return Math.min(Math.max(index, 0), this.levels.length - 1);
  }
}
