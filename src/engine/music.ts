// One song, looped without a gap: decoded whole and repeated by Web Audio, sample to sample (an <audio>
// element with `loop` seeks back to the start, which can leave a short silence). The MP3s' padding is
// trimmed by the browser's decoder, from the tag ffmpeg writes in the file.
//
// A decoded song is big (about 23 MB a minute at 48 kHz), so only the last one played stays decoded; the others
// keep just the bytes of their file.

/** The last song decoded, so a rematch on the same stage starts at once. */
let decoded: { track: MusicTrack; buffer: AudioBuffer } | null = null;

export class MusicTrack {
  /** full address of the file */
  readonly src: string;
  private readonly bytes: Promise<ArrayBuffer | null>;
  /** the decoding under way, so asking twice doesn't decode twice */
  private decoding: Promise<AudioBuffer | null> | null = null;
  private playing: { source: AudioBufferSourceNode; fade: GainNode; volume: GainNode; startedAt: number } | null = null;
  /** where to go on from, in seconds */
  private position = 0;
  /** should be sounding (it may still be decoding) */
  private wanted = false;
  private level = 1;

  /** Starts downloading at once; a file that doesn't load stays silent. */
  constructor(src: string) {
    this.src = new URL(src, location.href).href;
    this.bytes = fetch(this.src)
      .then(res => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
  }

  /**
   * Plays from where it stopped, into `out`, as soon as it's decoded. While the browser holds sound back, the
   * context's clock stands still, and the song starts when the context does.
   */
  async play(ctx: AudioContext, out: AudioNode): Promise<void> {
    if (this.wanted) return;
    this.wanted = true;
    const buffer = await this.decode(ctx);
    // paused, or already started by another play(), while it decoded
    if (!buffer || !this.wanted || this.playing) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const fade = ctx.createGain();
    const level = ctx.createGain();
    level.gain.value = this.level;
    source.connect(fade).connect(level).connect(out);
    source.start(0, this.position);
    this.playing = { source, fade, volume: level, startedAt: ctx.currentTime - this.position };
  }

  /** Stops, keeping the position. */
  pause(): void {
    this.wanted = false;
    const p = this.playing;
    if (!p) return;
    this.playing = null;
    this.position = (p.source.context.currentTime - p.startedAt) % p.source.buffer!.duration;
    p.source.stop();
    p.source.disconnect();
    p.fade.disconnect();
    p.volume.disconnect();
  }

  /** The next play() starts from the beginning. */
  rewind(): void {
    this.pause();
    this.position = 0;
  }

  /** Fades to silence in `time` seconds; it goes on, silent, until pause(). */
  fadeOut(time: number): void {
    if (!this.playing) return;
    const { gain, context } = this.playing.fade;
    gain.setValueAtTime(1, context.currentTime);
    gain.linearRampToValueAtTime(0, context.currentTime + time);
  }

  setVolume(volume: number): void {
    this.level = volume;
    if (this.playing) this.playing.volume.gain.value = volume;
  }

  private decode(ctx: AudioContext): Promise<AudioBuffer | null> {
    if (decoded?.track === this) return Promise.resolve(decoded.buffer);
    if (this.decoding) return this.decoding;
    decoded = null; // free the last song before making room for this one
    this.decoding = this.bytes
      // a copy: decoding takes the bytes away
      .then(bytes => bytes && ctx.decodeAudioData(bytes.slice(0)))
      .catch(() => null)
      .then(buffer => {
        this.decoding = null;
        if (buffer && this.wanted) decoded = { track: this, buffer };
        return buffer;
      });
    return this.decoding;
  }
}
