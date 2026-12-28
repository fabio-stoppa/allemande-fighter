// One song, looped without a gap: decoded whole and repeated by Web Audio, sample to sample (an <audio>
// element with `loop` seeks back to the start, which can leave a short silence). The MP3s' padding is
// trimmed by the browser's decoder, from the tag ffmpeg writes in the file.
//
// A song can have several layers: versions of the same length that run together, with one heard at a time
// (the menu's busy version and the quieter one of the fighter select). Changing layers crossfades on the beat.
//
// It can also have a lead-in: a short file played once, the first time the song starts, right into the loop.
//
// A decoded song is big (about 23 MB a minute at 48 kHz, for each layer), so only the last one played stays
// decoded; the others keep just the bytes of their files.

/** The crossfade between two layers, in seconds. */
const LAYER_FADE = 0.6;
/** The layers start this far ahead (s), so they all start on the same sample. */
const START_AHEAD = 0.02;

interface Decoded {
  /** one per layer */
  buffers: AudioBuffer[];
  leadIn: AudioBuffer | null;
}
/** The last song decoded, so a rematch on the same stage starts at once. */
let decoded: (Decoded & { track: MusicTrack }) | null = null;

interface Playing {
  /** one per layer, and then the lead-in when it was played */
  sources: AudioBufferSourceNode[];
  /** one per layer: 1 for the one heard, 0 for the others */
  layers: GainNode[];
  fade: GainNode;
  volume: GainNode;
  /** when, on the context's clock, the loop's start would have been (ahead of now during the lead-in) */
  startedAt: number;
}

export class MusicTrack {
  /** full addresses of the files: one per layer, and then the lead-in */
  readonly srcs: string[];
  private readonly bytes: Promise<(ArrayBuffer | null)[]>;
  private readonly hasLeadIn: boolean;
  private leadInPlayed = false;
  /** the decoding under way, so asking twice doesn't decode twice */
  private decoding: Promise<Decoded> | null = null;
  private playing: Playing | null = null;
  /** where to go on from, in seconds */
  private position = 0;
  /** should be sounding (it may still be decoding) */
  private wanted = false;
  private level = 1;
  /** the layer heard */
  private layer = 0;

  /** Starts downloading at once; a file that doesn't load stays silent. */
  constructor(layers: string[], leadIn = '') {
    this.hasLeadIn = !!leadIn;
    this.srcs = [...layers, ...(leadIn ? [leadIn] : [])].map(src => new URL(src, location.href).href);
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
    const { buffers, leadIn } = await this.decode(ctx);
    // paused, or already started by another play(), while it decoded
    if (!buffers.length || !this.wanted || this.playing) return;
    const fade = ctx.createGain();
    const level = ctx.createGain();
    level.gain.value = this.level;
    fade.connect(level).connect(out);
    const at = ctx.currentTime + START_AHEAD;
    // the loop comes in as the lead-in ends
    const withLeadIn = leadIn && !this.leadInPlayed && this.position === 0;
    const loopAt = withLeadIn ? at + leadIn.duration : at;
    this.leadInPlayed = true;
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
      source.connect(layers[i]);
      source.start(loopAt, this.position);
      return source;
    });
    if (withLeadIn) {
      const source = ctx.createBufferSource();
      source.buffer = leadIn;
      source.connect(fade);
      source.start(at);
      sources.push(source);
    }
    this.playing = { sources, layers, fade, volume: level, startedAt: loopAt - this.position };
  }

  /** Stops, keeping the position. */
  pause(): void {
    this.wanted = false;
    const p = this.playing;
    if (!p) return;
    this.playing = null;
    const [first] = p.sources;
    this.position = Math.max(0, first.context.currentTime - p.startedAt) % first.buffer!.duration;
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

  private decode(ctx: AudioContext): Promise<Decoded> {
    if (decoded?.track === this) return Promise.resolve(decoded);
    if (this.decoding) return this.decoding;
    decoded = null; // free the last song before making room for this one
    this.decoding = this.bytes
      // a copy: decoding takes the bytes away
      .then(files => Promise.all(files.map(async f => (f ? ctx.decodeAudioData(f.slice(0)).catch(() => null) : null))))
      .then(files => {
        this.decoding = null;
        const leadIn = this.hasLeadIn ? files[files.length - 1] : null;
        const buffers = files.slice(0, this.hasLeadIn ? -1 : undefined).filter(b => b !== null);
        if (buffers.length && this.wanted) decoded = { track: this, buffers, leadIn };
        return { buffers, leadIn };
      });
    return this.decoding;
  }
}
