---
name: content
description: Add or change a teacher (fighter) or a stage: folders, fighter.json/stage.json fields, index.json, stage lore, background images and looping background.mp4 videos, the menu video. Use for any change under public/.
---

# Content (public/)

Everything a non-programmer edits lives in `public/`. `npm test` validates all of it, so run it after every change.
Validation messages are in Portuguese on purpose (the content authors read them).

## New teacher

1. `cp -r public/fighters/_modelo public/fighters/<id>`. The id is lowercase, digits and hyphens.
2. Add `<id>` to `public/fighters/index.json`.
3. In `fighter.json`, only `name` is required. Defaults are in `src/core/config.ts` (`DEFAULT_FIGHTER`).
   The real examples are `public/fighters/chamy/fighter.json` and `public/fighters/tio-gui/fighter.json`.
   Name the three specials: `special` (projectile), `rising`, `rush`, each with `name` and `color`.
4. Images: see the `sprites` skill. Name sound: see the `audio` skill. Also add a `venceu-<id>` announcer line.
5. The old format `"attacks": {"punch", "kick"}` still works: they become the medium attacks, and light and heavy are derived.

## New stage

1. `public/stages/<id>/stage.json`: `{ "name", "floor", "width", "music"?, "lore"?, "colors" }`.
   - `width` 480–1440 (480 = static camera, default 640). `floor` 100–270: adjust until the feet touch the drawn floor.
   - `lore`: about 3 lines of Portuguese text, shown on stage select.
2. Add `<id>` to `public/stages/index.json`.
3. `background.png` at 2× (height 540, width 2×`width`). Keep the top 96 px dark (life bars) and the floor clear.
   Without an image, the game draws a rehearsal room from `colors`.

## Animated backgrounds

`background.mp4` in the stage folder plays in a loop instead of the image. Keep the png as the fallback.
The menu video is `"menuVideo"` in `public/game.json` (`menu/background.mp4`).
Use 16:9, a static camera and no audio. It's scaled to cover the stage width and anchored at the bottom (the top gets cropped).
Make it ping-pong so the loop doesn't jump:

```sh
ffmpeg -i original.mp4 -filter_complex "[0:v]scale=1600:900,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1[out]" \
  -map "[out]" -an -crf 23 -pix_fmt yuv420p -movflags +faststart background.mp4
```

The loader probes the mp4 (`probeVideo`, 8 s timeout) and falls back to the image. `stage.ts` tints the
background with its own dominant color (`BG_TINT`) so the fighters pop. Change that instead of darkening the image.

## New JSON field checklist

When adding a field to fighter.json or stage.json:

1. `src/core/types.ts`: add it to the interface (with a doc comment).
2. `src/content/validate.ts`: validate it, with the error message in Portuguese.
3. `tests/content.test.ts`: add a validator test case.
4. The README section for that file.
