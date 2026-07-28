import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.packman.game',
  appName: 'Packman',
  // Сюда Angular складывает production-сборку (`npm run build`).
  webDir: 'dist/packman/browser',
  // Игра строго офлайн: сервер не используется, WebView грузит бандл локально.
  android: {
    // Разрешаем только локальные ресурсы — никаких внешних переходов из WebView.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#0a0a1a',
      androidSplashResourceName: 'splash',
      showSpinner: false,
    },
  },
};

export default config;
