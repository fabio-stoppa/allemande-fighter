// Fontes (vêm do npm e vão junto no build: funcionam sem internet).
// Os arquivos .css são importados em main.ts; aqui ficam só os nomes.

/** Letreiros, números e nomes: a fonte "de fliperama". */
export const DISPLAY = '"Press Start 2P", "Courier New", monospace';
/** Textos pequenos (dicas, legendas): pixel também, mas mais estreita e fácil de ler. */
export const BODY = 'Silkscreen, "Courier New", monospace';
/** Logotipo: serifada grossa da faixa ALLEMANDE, como no brasão da escola. */
export const SLAB = '"Alfa Slab One", Georgia, serif';
/** Logotipo: letreiro condensado do FIGHTER. */
export const IMPACT = 'Anton, Impact, "Arial Black", sans-serif';

/** Espera as fontes chegarem; o canvas não redesenha sozinho quando uma fonte termina de carregar. */
export async function loadFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load('8px "Press Start 2P"'),
      document.fonts.load('8px Silkscreen'),
      document.fonts.load('bold 8px Silkscreen'),
      document.fonts.load('8px "Alfa Slab One"'),
      document.fonts.load('8px Anton'),
    ]);
  } catch {
    // sem as fontes o jogo continua, com a monoespaçada do sistema
  }
}
