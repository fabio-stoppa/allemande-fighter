// Vídeos de fundo (menus e cenários): tocam enquanto alguma tela os desenha e pausam sozinhos
// quando ninguém desenha por um instante, para não gastar processamento à toa.

const idle = new WeakMap<HTMLVideoElement, ReturnType<typeof setTimeout>>();

/** Chame a cada quadro em que o vídeo é desenhado. */
export function keepPlaying(video: HTMLVideoElement): void {
  if (video.paused) void video.play().catch(() => {});
  clearTimeout(idle.get(video));
  idle.set(
    video,
    setTimeout(() => video.pause(), 300),
  );
}

/** O vídeo já tem imagem para desenhar. */
export const videoReady = (video: HTMLVideoElement): boolean => video.readyState >= 2;
