type Sound = "page" | "riffle" | "open";

/** Decode ahead of the first gesture; schedule foley on the same frame as the fold. */
export class PaperAudio {
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private enabled = true;
  private disposed = false;
  private pending: { sound: Sound; requested: number; volume: number } | null = null;
  private active = new Set<{ source: AudioBufferSourceNode; gain: GainNode }>();
  private controller = new AbortController();

  constructor() {
    // Offline decoding does not open an audio output or require autoplay permission.
    const decoder = new OfflineAudioContext(2, 1, 44100);
    for (const [key, file] of Object.entries({ page: "page-turn-tight.wav", open: "cover-open.wav" })) {
      void fetch(`/audio/${file}`, { signal: this.controller.signal })
        .then(response => { if (!response.ok) throw new Error("Audio unavailable"); return response.arrayBuffer(); })
        .then(data => decoder.decodeAudioData(data))
        .then(buffer => {
          if (this.disposed) return;
          this.buffers.set(key, buffer);
          const queued = this.pending;
          if (queued && (queued.sound === "riffle" ? "page" : queued.sound) === key) {
            this.pending = null;
            if (performance.now() - queued.requested < 350) this.play(queued.sound, queued.volume);
          }
        }).catch(() => { /* Audio never blocks reading. */ });
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (this.context && this.output) this.output.gain.setTargetAtTime(enabled ? 0.85 : 0, this.context.currentTime, 0.01);
    if (!enabled) { this.pending = null; this.stopActive(); }
  }

  unlock() {
    if (!this.enabled || this.disposed) return;
    try {
      if (!this.context) {
        this.context = new AudioContext({ latencyHint: "interactive" });
        this.output = this.context.createGain();
        this.output.gain.value = 0.85;
        this.output.connect(this.context.destination);
      }
      if (this.context.state === "suspended") void this.context.resume().catch(() => {});
    } catch { /* Browser audio may be disabled. */ }
  }

  page() { this.play("page"); }
  riffle() { this.play("riffle", 0.48); }
  cover(opening: boolean) { this.play("open", opening ? 1 : 0.55); }

  private play(sound: Sound, volume = 1) {
    if (!this.enabled || this.disposed || !this.context || !this.output) return;
    const buffer = this.buffers.get(sound === "riffle" ? "page" : sound);
    if (!buffer) { this.pending = { sound, volume, requested: performance.now() }; return; }
    if (sound !== "riffle") this.stopActive();
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const riffle = sound === "riffle";
    source.playbackRate.value = riffle ? 1.55 + Math.random() * 0.15 : 1;
    const duration = riffle ? 0.14 : buffer.duration;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.003);
    gain.gain.setValueAtTime(volume, now + Math.max(0.004, duration - 0.025));
    gain.gain.linearRampToValueAtTime(0, now + duration);
    source.connect(gain).connect(this.output);
    const entry = { source, gain };
    this.active.add(entry);
    source.onended = () => { source.disconnect(); gain.disconnect(); this.active.delete(entry); };
    // The trimmed page recording starts at its audible attack, with no offset delay.
    source.start(now, riffle ? Math.random() * 0.16 : 0);
    source.stop(now + duration);
  }

  private stopActive() {
    if (!this.context) return;
    for (const entry of this.active) {
      entry.gain.gain.cancelScheduledValues(this.context.currentTime);
      entry.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.008);
      entry.source.stop(this.context.currentTime + 0.03);
    }
  }

  dispose() {
    this.disposed = true;
    this.pending = null;
    this.controller.abort();
    for (const entry of this.active) entry.source.stop();
    this.active.clear();
    if (this.context && this.context.state !== "closed") void this.context.close().catch(() => {});
    this.context = null;
  }
}
