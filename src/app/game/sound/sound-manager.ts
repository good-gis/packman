/**
 * Процедурные звуки игры на чистом Web Audio API — без аудиофайлов,
 * поэтому всё работает строго офлайн.
 *
 * Политика автоплея: AudioContext создаётся/пробуждается только из обработчика
 * пользовательского жеста (первый тап/клавиша — см. вызовы unlock() в GameScene).
 * До этого все play*-методы тихо игнорируются.
 */

type OscillatorKind = OscillatorType;

const MASTER_VOLUME = 0.2;

export class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private wakaToggle = false;
  private muted = false;

  get isMuted(): boolean {
    return this.muted;
  }

  /** Вкл/выкл звук (состояние сцена сохраняет в офлайн-хранилище). */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setValueAtTime(muted ? 0 : MASTER_VOLUME, this.ctx.currentTime);
    }
  }

  /** Вызывать из обработчика жеста пользователя (pointerdown/keydown). */
  unlock(): void {
    if (this.ctx === null) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) {
        return; // Web Audio недоступен — игра останется беззвучной.
      }
      // 'interactive' — минимальная выходная задержка (для Android WebView
      // это главный доступный из кода рычаг против отставания звука).
      try {
        this.ctx = new Ctor({ latencyHint: 'interactive' });
      } catch {
        this.ctx = new Ctor();
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_VOLUME;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  /** «Вака-вака»: чередование двух тонов на каждую съеденную точку. */
  playWaka(): void {
    this.wakaToggle = !this.wakaToggle;
    if (this.wakaToggle) {
      this.tone(520, 300, 0.09, 'square', 0, 0.5);
    } else {
      this.tone(300, 520, 0.09, 'square', 0, 0.5);
    }
  }

  /** Сбор энерджайзера: восходящий свип. */
  playEnergizer(): void {
    this.tone(150, 900, 0.35, 'sawtooth', 0, 0.6);
  }

  /** Начало режима Frightened: низкое «покачивание». */
  playFrightened(): void {
    this.tone(200, 120, 0.45, 'triangle', 0, 0.7);
    this.tone(120, 200, 0.45, 'triangle', 0.45, 0.7);
  }

  /** Пакман съел испуганного призрака: быстрый «зип» вверх. */
  playGhostEaten(): void {
    this.tone(300, 1200, 0.18, 'square', 0, 0.6);
  }

  /** Смерть Пакмана: нисходящее глиссандо. */
  playDeath(): void {
    this.tone(600, 60, 0.9, 'sawtooth', 0, 0.7);
  }

  /** Уровень пройден: короткое арпеджио. */
  playLevelClear(): void {
    const notes = [523, 659, 784, 1047];
    notes.forEach((freq, i) => this.tone(freq, freq, 0.14, 'square', i * 0.13, 0.6));
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorKind,
    delay = 0,
    volume = 1,
  ): void {
    if (!this.ctx || !this.master || this.ctx.state !== 'running') {
      return;
    }
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 1), t0 + duration);
    }

    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }
}
