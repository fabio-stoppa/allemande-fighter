---
name: sprites
description: Make or fix a teacher's sprite sheet (sheet.png), art.png, portraits (hudFace) or special-move effect images. Use for AI image prompts, assembling strips with tools/build_sheet.py, fixing crooked sheets with tools/repack_sheet.py, and tuning spriteHeight/feet.
---

# Sprites

## The pipeline (64-frame sheet, the current standard)

1. **Prompts**: `tools/sprite-prompt.md` has everything (art.png, 16 strips, projectile, fx). Fill the
   `[brackets]`. Each strip = the idle pose + 4 poses. Strip 16 has 3 poses.
2. **Assemble**: `python3 tools/build_sheet.py public/fighters/<id>/sheet.png <dir>/strip*.png`
   - The idle pose of strip 1 sets the scale for every strip (`--height`, default 400 px).
   - It prints the figures found per strip. Expected: 5, and 4 for the last strip. A different count means
     two figures touched or one got split: regenerate that strip, or use `--pick`.
   - `--pick tools/picks/<id>.txt`: frame-by-frame source (`3.2` = strip 3, 2nd figure counting the idle;
     `old:N` = frame N of `--fill OLD.png`). A `scale 11 1.25` line enlarges a strip drawn too small.
     Existing examples: `tools/picks/chamy.txt`, `tools/picks/tio-gui.txt`.
   - `--fill OLD_SHEET.png`: frames not covered yet come from the old sheet (gradual replacement).
   - One image per frame (idle + that pose, file named `24._Light_punch_….png`): `tools/frames_to_picks.py`
     reads the frame numbers from the names, links the strips in order and writes the picks file
     (with `ref`: each strip is scaled by its own idle). Usage in its docstring.
   - Full-size + SD (Chamy): build `sheet.png` with `--height 720` (keeps it under 8192 px wide) and make
     `sheet-sd.png` exactly half of it (Pillow LANCZOS, `w//2, h//2`); `feet` is in sheet.png pixels (18 at 720).
     The SD one loads on phones, 16-BIT, 480p, 720p and BAIXA; the test checks it's exactly half.
3. **fighter.json**: paste the `sheet` block from the end of `tools/sprite-prompt.md` (8×8, fps 8, feet 10).
4. `npm test` checks that the grid divides evenly and that the frame numbers exist.

Needs only Pillow (`pip install pillow`). Run the scripts with `python3`, outside `public/`.

## Size tuning (the usual follow-up)

- `spriteHeight` = on-screen height of the **whole cell**, not the body. build_sheet prints the cell
  size and how much of it the idle pose fills. If the cell gets taller, raise `spriteHeight` by the same ratio.
- `heightCm` instead of `spriteHeight` lets the loader measure the idle figure and size it from the real
  height (`sizeFromHeight` in `config.ts`). `build` (`slim`/`normal`/`big`) sets the collision width.
- **The rules come first, the art follows them.** Nothing that decides who hits whom is read from the drawings
  (AI sheets aren't consistent). Body size comes from `heightCm` (`BODY_RATIO` of the person's height);
  where it can be hit is `BODY_PARTS` of that box (legs, torso, narrower head); attack boxes (`y`, `h`) are
  written for an 80 px body and scaled to it (`fitAttacksToBody`); `reach` and the attack's hittable limb
  (`LIMB_SHORTER`) come from fighter.json. Only the hit sparks use the drawing (the loaded fighter's `tips`).
- Open the game with `?hitboxes` to see the boxes (cyan: can be hit, red: attack). When a fist or foot is drawn
  outside its red box, redraw that frame to match; don't change the box to fit the art.
- `feet` = image pixels between the soles and the cell bottom. 10 at `--height 400` sinks the soles about 3 game px
  into the floor so the fighter stands in their shadow.
- `breath` (in `sheet`, default 0.74) = where the idle breathing cuts the frame, as a fraction of its height from the
  top; above it rises 1 game px. Put it across something plain (trousers, coat). A line through a belt or sash shows.
- Fighter looks blurry or shimmery: pixel art only stays crisp at integer scale (`render.ts`). Leave it.

## Crooked single-image sheets

`python3 tools/repack_sheet.py IN.png public/fighters/<id>/sheet.png --cols 4 --rows 5 --jump 7 [--each]`
finds each blob, re-grids it, and puts the feet at the cell base. `--each` puts every frame on the base,
including air frames (the game raises the fighter), which is right for full sheets.

## Rules that save regenerations

- Facing RIGHT, transparent background, full body, same scale everywhere. The game mirrors the sprite.
- **Body only.** Projectile and uppercut trail are separate images (`projectile.png`, `rising-fx.png`),
  or drawn by the game in the special's color when missing. The rush ring is always drawn by the game.
- No capes, ribbons or instruments sticking out: they break the blob separation and the hitboxes.
- Missing poses fall back automatically (`poseFallbacks` in `src/core/animation.ts`): a crouch attack uses the
  squashed standing one, an air attack uses the standing one, knockdown uses ko, rising uses chp, rush uses hk
  (mirrored to fake a spin).

## Animated projectile

`python3 tools/cut_projectile.py public/fighters/<id> NORMAL_DIR [MAX_DIR]` turns AI sheets into
`projectile-anim.png` (6×2-cell sheets, any number of variations: row 1 the ball forming and flying, row 2
the impact) and `projectile-max.png` (one image per MAX frame, looped). It lines each flight frame up on its
white-hot core (sheets whose frames touch are split between their bright heads). Layout and on-screen size:
`SHOT_ANIM` in `config.ts`. Chamy and Tio Gui both have one; projectile.png is only the fallback for a new teacher.
Takes ~20 s (pure-Pillow blob split). Check the result with a preview on a dark background, not in the game first.

## Portraits

`art.png` + `"hudFace": {"x", "y", "size"}` (a face square in art.png pixels) gives the select and HUD portraits.
Find the square by opening art.png in an image viewer, not by reading the file.

## tools/gen_tio_gui.py

It's the old procedural Tio Gui. Running it **overwrites** the current tio-gui sheet.png and portrait.png. Don't run it.
