# Packman

Клон Pac-Man для Android. Строго офлайн, без рекламы и встроенных покупок.
Локальный рекорд и топ-10 рейтинг на устройстве, 3 уровня, 4 призрака
с классическим ИИ (target tiles), режим Frightened, звук на Web Audio.

## Стек

- **UI** — Angular 18 (standalone components, RxJS): меню, рейтинг, HUD, D-Pad.
- **Движок** — Phaser 3: рендеринг, игровой цикл, сцены (внедрён в Angular).
- **Упаковка** — Capacitor 6 (Android).
- **Хранение** — `@capacitor/preferences` (Android: SharedPreferences, браузер: localStorage). Сеть не используется вообще: в `AndroidManifest.xml` удалено разрешение `INTERNET`.

## Требования

- Node.js 20+ и npm — для разработки и веб-сборки.
- Для сборки APK дополнительно: JDK 17 и Android SDK (проще всего — через Android Studio).

## Запуск для разработки

```bash
npm install
npm start          # dev-сервер: http://localhost:4200
```

Управление: стрелки / WASD на клавиатуре, на тач-экране — экранный D-Pad.
Звук включается после первого тапа/клавиши (политика автоплея браузеров).

## Тесты и проверки

```bash
node scripts/test-ghost-ai.ts   # ИИ призраков: стены, застревания, режимы chase/frightened/eaten
node scripts/validate-maps.ts   # валидация карт: форма, спавны, достижимость всех точек (BFS)
```

## Сборка веб-версии

```bash
npm run build      # production-бандл в dist/packman/browser
```

## Сборка Android APK

```bash
npm run android:sync     # веб-сборка + копирование в нативный проект (android/)
npm run android:open     # открыть проект в Android Studio
```

Дальше либо запуск из Android Studio, либо из командной строки:

```bash
cd android
./gradlew assembleDebug      # APK: android/app/build/outputs/apk/debug/app-debug.apk
```

Ориентация зафиксирована в portrait (`android:screenOrientation` в манифесте).

### Иконка и сплэш-скрин

Исходники генерируются скриптом (`resources/icon.png`, `resources/splash.png`),
раскладка по dpi — через `@capacitor/assets`:

```bash
npm run assets:generate
```

## Структура проекта

```
src/
├── assets/maps/                 # карты уровней (JSON: '#' стена, '.' точка,
│                                #   'o' энерджайзер, 'P' пакман, 'G' призрак)
└── app/
    ├── core/services/
    │   ├── game-bridge.service.ts   # мост Angular <-> Phaser (RxJS Subjects)
    │   ├── storage.service.ts       # рекорд + топ-10 (офлайн)
    │   └── map.service.ts           # реестр карт, прогресс открытия уровней
    ├── game/
    │   ├── phaser-game.component.ts # Angular-хост для Phaser.Game
    │   ├── logic/ghost-ai.ts        # чистая навигация и целевые тайлы призраков
    │   ├── entities/ghost.ts        # класс призрака (режимы chase/frightened/eaten)
    │   ├── sound/sound-manager.ts   # процедурные звуки (Web Audio, без файлов)
    │   ├── models/level-map.model.ts
    │   └── scenes/game.scene.ts     # основная сцена
    └── pages/                       # menu / game (+ D-Pad) / leaderboard
scripts/
    ├── test-ghost-ai.ts         # тестовый сценарий ИИ (node, без фреймворков)
    ├── validate-maps.ts         # валидация карт
    └── generate-assets.mjs      # генератор иконки/сплэша
```

## Как добавить уровень

1. Создать `src/assets/maps/level-N.json` (19x21, формат см. выше).
2. Добавить запись в `MapService.levels`.
3. Проверить: `node scripts/validate-maps.ts`.

## Архитектурные заметки

- Phaser работает **вне зоны Angular** (`NgZone.runOutsideAngular`), иначе 60 fps
  дёргали бы change detection. Все события из движка возвращаются в зону
  через `GameBridgeService`.
- Зависимости Angular передаются в сцену через `game.registry`
  (колбэк `preBoot` в `phaser-game.component.ts`).
- Логика ИИ призраков (`ghost-ai.ts`) не зависит от Phaser и тестируется в Node.
- Счёт и жизни сохраняются между уровнями (флаг `keepSession` в registry);
  «Новая игра» сбрасывает сессию.
