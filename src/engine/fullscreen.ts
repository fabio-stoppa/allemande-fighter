// Full screen on/off, shared by the options screen and the gamepad shortcut (R3 + A).

/**
 * An iPhone browser (Chrome there is Safari's engine too): it never lets a page go full screen, but the game
 * added to the Home Screen opens without the browser's bars. False once it's running from there.
 */
export function fullscreenNeedsInstall(): boolean {
  if (typeof document === 'undefined' || document.fullscreenEnabled) return false;
  const installed = (navigator as { standalone?: boolean }).standalone;
  return /iPhone|iPod/.test(navigator.userAgent) && !installed;
}

/**
 * Enters or leaves full screen (Esc also leaves it). Resolves to false when the browser refuses:
 * entering needs a key press, click or touch just before, and a gamepad press doesn't count.
 */
export function toggleFullscreen(): Promise<boolean> {
  const request = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  return request.then(
    () => true,
    () => false,
  );
}
