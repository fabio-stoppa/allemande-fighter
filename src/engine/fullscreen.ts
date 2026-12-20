// Full screen on/off, shared by the options screen and the gamepad shortcut (R3 + A).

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
