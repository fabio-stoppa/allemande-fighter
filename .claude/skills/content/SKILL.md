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
   `"vfx"` picks how the game draws them: `"glow"` (default), `"plasma"` (electric) or `"sound"` (sound waves).
4. Images: see the `sprites` skill. Name sound: see the `audio` skill. Also add a `venceu-<id>` announcer line.
5. The old format `"attacks": {"punch", "kick"}` still works: they become the medium attacks, and light and heavy are derived.
6. Matchup feel, all data (logic-first, no per-frame boxes):
   - `"crouch"` (0.45–0.85, default 0.66): body height crouching, as a fraction of the standing height.
     Below ~0.62, standing punches from someone the same size go over it (kicks still hit).
   - Any move's box can be overridden: `"attacks": { "hp": { "y": 56 } }` raises the standing heavy punch,
     so it whiffs on default crouches (y/h are for an 80-unit body; they scale with `heightCm`).

## New stage

1. `public/stages/<id>/stage.json`: `{ "name", "width", "music"?, "lore"?, "colors" }`.
   - `width` 480–1440 (480 = static camera, default 640). There is no per-stage floor: the feet are always at
     `FLOOR` (240, `src/core/config.ts`), so the background must have its floor line there (see `tools/background-prompt.md`).
   - `lore`: about 3 lines of Portuguese text, shown on stage select.
   - `light` (optional): the color of the room's light on the fighters, `"#ff8a5c"` or a list from left to right
     (only the hue counts). Without it, `stripLights` in `src/engine/stage.ts` measures it from the background's
     brightest spots, which goes wrong when those are a bright floor or a whiteboard instead of lamps.
2. Add `<id>` to `public/stages/index.json`.
3. Background: 16:9, `width` 640. The still (`background.jpg` or `.png`, a png wins) stays at the
   generator's full resolution, never shrunk; the video is 1920 × 1080. The hidden top quarter shows during
   jumps. Prompts, the perspective layout guide (`tools/background-guide.png`) and every step are in
   `tools/background-prompt.md`; `tools/bg_frames.py` turns AI frames into the loop (`frames`) and fixes
   people that look too close (`expand`, `merge`). Reference: `public/stages/sala-de-ensaio`.
   Without an image, the game draws a rehearsal room from `colors`.

## Animated backgrounds

`background.mp4` in the stage folder plays in a loop instead of the image. Keep the still (jpg or png) as the fallback.
The menu video is `"menuVideo"` in `public/game.json` (`menu/background.mp4`).
The CRÉDITOS screen rolls `"credits"` from `public/game.json` (`[{ "title": "…", "names": ["…"] }]`), then the
teachers' and stages' names, read from the content on their own.
Stages: 16:9, 1920 × 1080, a static camera and no audio, made with `tools/bg_frames.py frames` from about 8
AI frames, or from a video generator (see `tools/background-prompt.md`). It's scaled to cover the stage width
and anchored at the bottom: the top quarter is hidden and shows during jumps. The menu video is 16:9 too.
For a video clip, make it ping-pong so the loop doesn't jump:

```sh
ffmpeg -i original.mp4 -filter_complex "[0:v]scale=1920:1080:flags=lanczos,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1[out]" \
  -map "[out]" -an -crf 18 -pix_fmt yuv420p -movflags +faststart background.mp4
```

Every `background.mp4` (stages and menu) also gets a small copy, `background-sd.mp4`, 640 px wide (at most
854, checked by `tests/content.test.ts`). The loader uses it on phones and at 16-BIT/480p, where the canvas is
small anyway. BAIXA quality (OPÇÕES › QUALIDADE) draws the stage's still image instead of either video.

```sh
ffmpeg -i background.mp4 -an -vf "scale=640:-2:flags=lanczos" -c:v libx264 -profile:v main -pix_fmt yuv420p \
  -crf 24 -preset slow -movflags +faststart background-sd.mp4
```

A teacher's art is `art.webp` (WebP quality 95, like the sheet: see the `sprites` skill; the lossless master PNG stays in
`../allemande-fighter-media/masters/<id>/`). A large one (over ~1024 px) gets a small copy too: `art-sd.webp`,
**exactly half** its size, because `hudFace` and `eyes` stay in art.webp pixels and the drawing code halves them
(`tests/content.test.ts` checks it). The HUD portraits always use it; the select screen and MAX cut-in use it on phones,
at 16-BIT/480p and in BAIXA quality. Both come from the master:
`python3 tools/to_webp.py MASTER/art.png public/fighters/<id>/art.webp --sd`

The loader probes the mp4 (`probeVideo`, 8 s timeout) and falls back to the image. `stage.ts` tints the
background with its own dominant color (`BG_TINT`) so the fighters pop. Change that instead of darkening the image.

## New JSON field checklist

When adding a field to fighter.json or stage.json:

1. `src/core/types.ts`: add it to the interface (with a doc comment).
2. `src/content/validate.ts`: validate it, with the error message in Portuguese.
3. `tests/content.test.ts`: add a validator test case.
4. The README section for that file.
