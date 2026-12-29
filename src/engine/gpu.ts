// Which kind of graphics card the browser draws with, found out once from WebGL's renderer name.
import { gpuKind, type GpuKind } from '../core/fps.ts';

let kind: GpuKind | undefined;

/** none: drawn on the CPU (acceleration off or blocked); integrated: the processor's own graphics; ok: anything else. */
export function gpuInUse(): GpuKind {
  if (kind === undefined) {
    const gl = document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true });
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    kind = gpuKind(renderer);
  }
  return kind;
}
