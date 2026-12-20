// Fonts (come from npm and ship with the build: they work offline).
// The .css files are imported in main.ts; only the names live here.

/** Banners, numbers and names: the "arcade" font. */
export const DISPLAY = '"Press Start 2P", "Courier New", monospace';
/** Small text (hints, captions): also pixel, but narrower and easier to read. */
export const BODY = 'Silkscreen, "Courier New", monospace';
/** Logo: the heavy serif of the ALLEMANDE banner, as in the school's crest. */
export const SLAB = '"Alfa Slab One", Georgia, serif';
/** Logo: the condensed FIGHTER lettering. */
export const IMPACT = 'Anton, Impact, "Arial Black", sans-serif';

/** Waits for the fonts to arrive; the canvas doesn't redraw by itself when a font finishes loading. */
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
    // without the fonts the game continues, with the system monospace
  }
}
