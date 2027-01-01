// One song, looped without a gap: decoded whole and repeated by Web Audio, sample to sample (an <audio>
// element with `loop` seeks back to the start, which can leave a short silence). The MP3s' padding is
// trimmed by the browser's decoder, from the tag ffmpeg writes in the file.
//
// A song can have several layers: versions of the same length that run together, with one heard at a time
// (the menu's busy version and the quieter one of the fighter select). Changing layers crossfades on the beat.
//
// A song can also open with an intro: with `loopFrom`, the loop goes back to that point instead of the start, so what
// comes before it plays once each time the song starts from the beginning.
//
// A decoded song is big (about 23 MB a minute at 48 kHz, for each layer), so only the last one played stays
// decoded; the others keep just the bytes of their files.

/** The crossfade between two layers, in seconds. */
const LAYER_FADE = 0.6;
/** The layers start this far ahead (s), so they all start on the same sample. */
const START_AHEAD = 0.02;

/** The last song decoded, so a rematch on the same stage starts at once. */
let decoded: { track: MusicTrack; buffers: AudioBuffer[] } | null = null;

interface Playing {
  sources: AudioBufferSourceNode[];
  /** one per layer: 1 for the one heard, 0 for the others */
  layers: GainNode[];
  fade: GainNode;
  volume: GainNode;
  /** when, on the context's clock, the song's start would have been */
  startedAt: number;
}

export class MusicTrack {
  /** full addresses of the files, one per layer */
  readonly srcs: string[];
  private readonly bytes: Promise<(ArrayBuffer | null)[]>;
  /** the decoding under way, so asking twice doesn't decode twice */
  private decoding: Promise<AudioBuffer[]> | null = null;
  private playing: Playing | null = null;
  /** where to go on from, in seconds */
  private position = 0;
  /** should be sounding (it may still be decoding) */
  private wanted = false;
  private level = 1;
  /** the layer heard */
  private layer = 0;

  /** where the loop goes back to, in seconds (the end of the intro) */
  private readonly loopFrom: number;

  /** Starts downloading at once; a file that doesn't load stays silent. */
  constructor(srcs: string[], loopFrom = 0) {
    this.loopFrom = loopFrom;
    this.srcs = srcs.map(src => new URL(src, location.href).href);
    this.bytes = Promise.all(
      this.srcs.map(src =>
        fetch(src)
          .then(res => (res.ok ? res.arrayBuffer() : null))
          .catch(() => null),
      ),
    );
  }

  /**
   * Plays from where it stopped, into `out`, as soon as it's decoded. While the browser holds sound back, the
   * context's clock stands still, and the song starts when the context does.
   */
  async play(ctx: AudioContext, out: AudioNode): Promise<void> {
    if (this.wanted) return;
    this.wanted = true;
    const buffers = await this.decode(ctx);
    // paused, or already started by another play(), while it decoded
    if (!buffers.length || !this.wanted || this.playing) return;
    const fade = ctx.createGain();
    const level = ctx.createGain();
    level.gain.value = this.level;
    fade.connect(level).connect(out);
    const at = ctx.currentTime + START_AHEAD;
    const heard = Math.min(this.layer, buffers.length - 1);
    const layers = buffers.map((_, i) => {
      const gain = ctx.createGain();
      gain.gain.value = i === heard ? 1 : 0;
      gain.connect(fade);
      return gain;
    });
    const sources = buffers.map((buffer, i) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = this.loopFrom;
      source.loopEnd = buffer.duration;
      source.connect(layers[i]);
      source.start(at, this.position);
      return source;
    });
    this.playing = { sources, layers, fade, volume: level, startedAt: at - this.position };
  }

  /** Stops, keeping the position. */
  pause(): void {
    this.wanted = false;
    const p = this.playing;
    if (!p) return;
    this.playing = null;
    const [first] = p.sources;
    const played = Math.max(0, first.context.currentTime - p.startedAt);
    const end = first.buffer!.duration;
    // past the end, only the looped part repeats
    this.position = played < end ? played : this.loopFrom + ((played - end) % (end - this.loopFrom));
    for (const source of p.sources) source.stop();
    for (const node of [...p.sources, ...p.layers, p.fade, p.volume]) node.disconnect();
  }

  /** The next play() starts from the beginning. */
  rewind(): void {
    this.pause();
    this.position = 0;
  }

  /** Makes `layer` the one heard: a crossfade while it plays (a layer that didn't load leaves the last one). */
  setLayer(layer: number): void {
    if (layer === this.layer) return;
    this.layer = layer;
    const p = this.playing;
    if (!p) return;
    const now = p.fade.context.currentTime;
    const heard = Math.min(layer, p.layers.length - 1);
    // straight lines: the versions are alike enough (about 0.7 correlated) that equal power would bump the level
    p.layers.forEach(({ gain }, i) => {
      const from = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(from, now);
      gain.linearRampToValueAtTime(i === heard ? 1 : 0, now + LAYER_FADE);
    });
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

  private decode(ctx: AudioContext): Promise<AudioBuffer[]> {
    if (decoded?.track === this) return Promise.resolve(decoded.buffers);
    if (this.decoding) return this.decoding;
    decoded = null; // free the last song before making room for this one
    this.decoding = this.bytes
      // a copy: decoding takes the bytes away
      .then(files => Promise.all(files.map(async f => (f ? ctx.decodeAudioData(f.slice(0)).catch(() => null) : null))))
      .then(layers => {
        this.decoding = null;
        const buffers = layers.filter(b => b !== null);
        if (buffers.length && this.wanted) decoded = { track: this, buffers };
        return buffers;
      });
    return this.decoding;
  }
}
