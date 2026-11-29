class AudioManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }
  init() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
  }
  playTone(freq, type, duration) {
    if (this.muted || !this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    gain.gain.setValueAtTime(0.1, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  }
  playJump() { this.playTone(400, 'square', 0.1); }
  playHit() { this.playTone(100, 'sawtooth', 0.3); }
  playStart() { this.playTone(600, 'sine', 0.1); }
  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }
}
export const audio = new AudioManager();