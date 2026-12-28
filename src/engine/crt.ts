// Tube-TV (CRT) filter, done with WebGL.
// The game draws on a hidden canvas; here that frame becomes a texture and goes through a shader
// that imitates an arcade monitor: curved screen, RGB phosphor mask, scanlines,
// smeared colors at the edges, bleeding glow, noise, jitter and a band that scrolls down slowly.
// It also bends the image for the liquid shockwaves (ripple.ts), with the filter on or off.
import { H } from '../core/config.ts';
import { MAX_RIPPLES, RIPPLE_REACH, type RippleState } from './ripple.ts';
import { settings, updateSettings } from './settings.ts';
import { view } from './view.ts';

const VERTEX = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAGMENT = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_out;    // canvas size on screen, in real pixels
uniform vec2 u_game;   // game size, in game pixels (480 x 270, wider with TELA LARGA)
uniform float u_time;  // seconds
uniform float u_on;    // 0 = clean image, 1 = CRT
uniform vec4 u_rip[${MAX_RIPPLES}]; // shockwaves: center (0..1), age (0..1), strength (0 = none)
uniform float u_ripReach; // how far a ring spreads by the end, in game pixels

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

// curved screen: the edges bend back a little
vec2 curve(vec2 uv) {
  uv = uv * 2.0 - 1.0;
  vec2 off = abs(uv.yx) / vec2(7.0, 5.5);
  uv = uv + uv * off * off;
  return uv * 0.5 + 0.5;
}

vec3 tap(vec2 uv) { return texture2D(u_tex, uv).rgb; }

// A liquid shockwave: the ring's crests push the image out and pull it in behind, and the water
// inside still sloshes a little; all of it calms down as the ring spreads. "ring" adds up how much
// of a crest this pixel sits on (for the colored fringe).
vec2 ripple(vec2 uv, vec4 r, inout float ring) {
  if (r.w <= 0.0) return vec2(0.0);
  vec2 d = (uv - r.xy) * u_game; // in game pixels, so the ring is round
  float dist = length(d);
  float radius = r.z * u_ripReach;
  float x = dist - radius;
  float width = 9.0 + r.z * 16.0;
  float calm = (1.0 - r.z) * (1.0 - r.z);
  float env = exp(-x * x / (width * width)) * calm * r.w;
  vec2 dir = dist > 0.001 ? d / dist : vec2(0.0);
  ring += env;
  vec2 crest = dir * sin(x * 0.32) * env * 7.0;
  float inside = smoothstep(radius, 0.0, dist) * calm * r.w;
  vec2 slosh = vec2(sin(d.y * 0.14 + r.z * 16.0), cos(d.x * 0.14 + r.z * 16.0)) * inside * 1.6;
  return (crest + slosh) / u_game;
}

void main() {
  float ring = 0.0;
  vec2 bent = v_uv;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) bent += ripple(v_uv, u_rip[i], ring);
  // the crest splits the colors a little, like light through water
  vec2 fringe = vec2(min(ring, 1.0) * 1.8 / u_game.x, 0.0);

  if (u_on < 0.5) {
    if (ring < 0.001) { gl_FragColor = vec4(tap(bent), 1.0); return; }
    vec3 c = vec3(tap(bent + fringe).r, tap(bent).g, tap(bent - fringe).b);
    gl_FragColor = vec4(c + min(ring, 1.0) * 0.06, 1.0);
    return;
  }

  vec2 uv = curve(bent);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  vec2 px = 1.0 / u_game; // one game pixel, in texture coordinates
  float row = uv.y * u_game.y;

  // unstable signal: the lines sway slightly and, every so often, a band jerks
  float wobble = sin(row * 0.7 + u_time * 9.0) * 0.06;
  float glitchBand = step(0.985, hash(vec2(floor(u_time * 6.0), 1.0)));
  float glitchRow = hash(vec2(floor(u_time * 6.0), 2.0)) * u_game.y;
  wobble += glitchBand * smoothstep(6.0, 0.0, abs(row - glitchRow)) * 1.6;
  uv.x += wobble * px.x;

  // separated colors, more at the edges (chromatic aberration)
  vec2 fromCenter = uv - 0.5;
  vec2 ca = fromCenter * px * 1.6 + vec2(px.x * 0.35, 0.0) + fringe;
  vec3 col;
  col.r = tap(uv + ca).r;
  col.g = tap(uv).g;
  col.b = tap(uv - ca).b;

  // bleeding glow (cheap bloom): average of the neighbors, only the bright parts
  vec3 glow = vec3(0.0);
  glow += tap(uv + vec2( 1.5,  0.0) * px);
  glow += tap(uv + vec2(-1.5,  0.0) * px);
  glow += tap(uv + vec2( 0.0,  1.5) * px);
  glow += tap(uv + vec2( 0.0, -1.5) * px);
  glow += tap(uv + vec2( 3.0,  0.0) * px);
  glow += tap(uv + vec2(-3.0,  0.0) * px);
  glow /= 6.0;
  col += max(glow - 0.45, 0.0) * 0.9;

  // scanlines: each game line is a beam; a bright color makes the beam thicker
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  float beam = abs(fract(row) - 0.5) * 2.0;
  float width = mix(0.55, 0.9, lum);
  float scan = 1.0 - smoothstep(width - 0.35, width + 0.25, beam) * 0.55;
  col *= scan;

  // phosphor mask (RGB aperture grille); disappears when the screen is small to avoid moiré
  float density = u_out.x / u_game.x;
  float maskAmount = clamp((density - 1.6) / 2.0, 0.0, 1.0) * 0.28;
  float triad = mod(gl_FragCoord.x, 3.0);
  vec3 mask = vec3(triad < 1.0 ? 1.0 : 0.6, (triad >= 1.0 && triad < 2.0) ? 1.0 : 0.6, triad >= 2.0 ? 1.0 : 0.6);
  col *= mix(vec3(1.0), mask * 1.25, maskAmount);

  // light band scrolling down slowly, noise and brightness flicker
  float roll = fract(uv.y * 0.6 - u_time * 0.08);
  col *= 1.0 + smoothstep(0.0, 0.08, roll) * smoothstep(0.16, 0.08, roll) * 0.045;
  col += (hash(uv * u_out + fract(u_time) * 100.0) - 0.5) * 0.055;
  col *= 1.0 + sin(u_time * 110.0) * 0.008;

  // dark corners and the tube's rounded edge
  vec2 v = uv * (1.0 - uv.yx);
  float vig = pow(clamp(v.x * v.y * 18.0, 0.0, 1.0), 0.28);
  col *= vig;

  // compensates for the darkening from the lines and the mask
  col *= 1.28;
  gl_FragColor = vec4(col, 1.0);
}`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
  return s;
}

export class Crt {
  private readonly gl: WebGLRenderingContext;
  private readonly tex: WebGLTexture;
  /** size the texture was last allocated at */
  private texW = 0;
  private texH = 0;
  private readonly u: Record<'out' | 'game' | 'time' | 'on' | 'rip' | 'ripReach', WebGLUniformLocation | null>;
  private readonly rip = new Float32Array(MAX_RIPPLES * 4);

  /** Returns null if the browser has no WebGL (then the game draws directly, without the filter). */
  static create(canvas: HTMLCanvasElement): Crt | null {
    try {
      // high-performance: on laptops with two GPUs, asks for the dedicated one
      const gl = canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
      return gl ? new Crt(gl) : null;
    } catch (err) {
      console.warn('CRT disabled:', err);
      return null;
    }
  }

  private constructor(gl: WebGLRenderingContext) {
    this.gl = gl;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'shader error');
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);

    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.u = {
      out: gl.getUniformLocation(prog, 'u_out'),
      game: gl.getUniformLocation(prog, 'u_game'),
      time: gl.getUniformLocation(prog, 'u_time'),
      on: gl.getUniformLocation(prog, 'u_on'),
      rip: gl.getUniformLocation(prog, 'u_rip'),
      ripReach: gl.getUniformLocation(prog, 'u_ripReach'),
    };
  }

  /** on/off (options screen, F4, or R3 + X on the gamepad); remembered between visits */
  get enabled(): boolean {
    return settings.crt;
  }

  toggle(): void {
    updateSettings({ crt: !settings.crt });
  }

  /**
   * Runs the game frame (the hidden canvas) through the filter and shows it on screen, bent by the
   * live `ripples`. `crt` false: only the bending, on the clean image.
   */
  render(source: HTMLCanvasElement, timeMs: number, ripples: readonly RippleState[] = [], crt = this.enabled): void {
    const gl = this.gl;
    const out = gl.canvas as HTMLCanvasElement;
    gl.viewport(0, 0, out.width, out.height);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    // blocky (nearest) for 16-bit and exact multiples; smooth when HD is stretched by an odd amount
    const ratio = out.width / source.width;
    const blocky = settings.resolution === '16bit' || Math.abs(ratio - Math.round(ratio)) < 0.01;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, blocky ? gl.NEAREST : gl.LINEAR);
    // RGBA is the browsers' fast path for copying a canvas into a texture (RGB may need a conversion),
    // and while the size stays the same, the texture is refilled instead of reallocated
    if (source.width !== this.texW || source.height !== this.texH) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      this.texW = source.width;
      this.texH = source.height;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    gl.uniform2f(this.u.out, out.width, out.height);
    gl.uniform2f(this.u.game, view.w, H);
    gl.uniform1f(this.u.time, timeMs / 1000);
    gl.uniform1f(this.u.on, crt ? 1 : 0);
    this.rip.fill(0);
    ripples.slice(0, MAX_RIPPLES).forEach((r, i) => this.rip.set([r.u, r.v, r.age, r.strength], i * 4));
    gl.uniform4fv(this.u.rip, this.rip);
    gl.uniform1f(this.u.ripReach, RIPPLE_REACH);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
