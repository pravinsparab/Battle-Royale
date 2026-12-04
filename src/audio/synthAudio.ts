import type { SimEvent } from '../sim/types';

export class SynthAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  playEvents(events: SimEvent[], listenerX: number, listenerY: number, localPlayerId: string): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;

    for (const ev of events) {
      if (ev.type === 'SHOT_FIRED') {
        const gain = this.attenuate(ev.x, ev.y, listenerX, listenerY, ev.weaponId === 'sniper' ? 1450 : 1050);
        if (gain > 0.02) this.playShot(ev.weaponId, gain);
      } else if (ev.type === 'HIT_CONFIRMED' && ev.attackerId === localPlayerId) {
        this.playHitmarker(ev.isKill, ev.armorBroken);
      } else if (ev.type === 'CRATE_BROKEN') {
        const gain = this.attenuate(ev.x, ev.y, listenerX, listenerY, 750);
        if (gain > 0.02) this.playNoiseBurst(520, 0.12, gain * 0.25);
      } else if (ev.type === 'EXPLOSION') {
        const gain = this.attenuate(ev.x, ev.y, listenerX, listenerY, 1500);
        if (gain > 0.02) this.playExplosion(gain);
      } else if (ev.type === 'DASH') {
        const gain = this.attenuate(ev.x, ev.y, listenerX, listenerY, 550);
        if (gain > 0.02) this.playNoiseBurst(900, 0.12, gain * 0.16);
      }
    }
  }

  private playShot(weaponId: string, volume: number): void {
    if (weaponId === 'fists') {
      this.playNoiseBurst(600, 0.07, volume * 0.14);
      return;
    }
    const freq = weaponId === 'sniper' ? 1600 : weaponId === 'shotgun' ? 850 : weaponId === 'ar' ? 1400 : 1900;
    const dur = weaponId === 'sniper' ? 0.2 : weaponId === 'shotgun' ? 0.16 : 0.085;
    this.playNoiseBurst(freq, dur, volume * 0.28);
    this.playThump(weaponId === 'shotgun' ? 120 : 170, 48, dur * 0.9, volume * 0.28);
  }

  private playHitmarker(isKill: boolean, armorBroken: boolean): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = isKill ? 2300 : armorBroken ? 1850 : 1400;
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isKill ? 0.09 : 0.035));
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  private playExplosion(volume: number): void {
    this.playNoiseBurst(260, 0.45, volume * 0.5);
    this.playThump(110, 28, 0.42, volume * 0.45);
  }

  private playNoiseBurst(filterFreq: number, duration: number, volume: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.1;

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(Math.max(0.001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  private playThump(startFreq: number, endFreq: number, duration: number, volume: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const now = this.ctx.currentTime;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

    gain.gain.setValueAtTime(Math.max(0.001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private attenuate(x: number, y: number, lx: number, ly: number, maxRange: number): number {
    const dist = Math.hypot(x - lx, y - ly);
    if (dist >= maxRange) return 0;
    if (dist <= 220) return 1;
    return 1 - (dist - 220) / (maxRange - 220);
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }
}
