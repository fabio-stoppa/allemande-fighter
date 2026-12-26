---
name: sprites
description: Make or fix a teacher's sprite sheet (sheet.webp), art.webp or portraits (hudFace). Use for AI image prompts, assembling strips with tools/build_sheet.py, fixing crooked sheets with tools/repack_sheet.py, and tuning spriteHeight/feet.
---

# Sprites

The game loads WebP (`sheet.webp`, `art.webp`, their `-sd` copies): quality 95, alpha exact (the game and
`npm run balance` measure the body from it). Work on **lossless PNG masters** kept outside the repo, in
`../allemande-fighter-media/masters/<id>/`, and export with `python3 tools/to_webp.py MASTER.png public/fighters/<id>/sheet.webp --sd`
(also writes the exact-half `-sd` copy). Never edit a WebP and save it again: each save loses a little more.
The save settings live in `tools/webp.py`.

## The pipeline (64-frame sheet, the current standard)

1. **Prompts**: `tools/sprite-prompt.md` has everything (art, 16 strips). Fill the
   `[brackets]`. Each strip = the idle pose + 4 poses. Strip 16 has 3 poses.
2. **Assemble** into the master, then export: `python3 tools/build_sheet.py ../allemande-fighter-media/masters/<id>/sheet.png <dir>/strip*.png`,
   then `python3 tools/to_webp.py ../allemande-fighter-media/masters/<id>/sheet.png public/fighters/<id>/sheet.webp --sd`
   - The idle pose of strip 1 sets the scale for every strip (`--height`, default 400 px).
   - It prints the figures found per strip. Expected: 5, and 4 for the last strip. A different count means
     two figures touched or one got split: regenerate that strip, or use `--pick`.
   - `--pick tools/picks/<id>.txt`: frame-by-frame source (`3.2` = strip 3, 2nd figure counting the idle;
     `old:N` = frame N of `--fill OLD.png`). A `scale 11 1.25` line enlarges a strip drawn too small; `shift 68 -45`
     moves a strip's figure sideways (sheet px), to keep a foot planted from frame to frame.
     Existing examples: `tools/picks/chamy.txt`, `tools/picks/tio-gui.txt`.
   - `--fill OLD_SHEET.png` (the master): frames not covered yet come from the old sheet (gradual replacement).
   - One image per frame (idle + that pose, file named `24._Light_punch_….png`): `tools/frames_to_picks.py`
     reads the frame numbers from the names, links the strips in order and writes the picks file
     (with `ref`: each strip is scaled by its own idle). Usage in its docstring.
   - Full-size + SD: build the master with `--height 720` (keeps it under 8192 px wide); `to_webp.py --sd` makes
     `sheet-sd.webp` exactly half of it; `feet` is in sheet.webp pixels (18 at 720).
     The SD one loads on phones, 16-BIT, 480p, 720p and BAIXA; the test checks it's exactly half.
3. **fighter.json**: paste the `sheet` block from the end of `tools/sprite-prompt.md` (8×8, fps 8, feet 10).
4. `npm test` checks that the grid divides evenly and that the frame numbers exist.

Needs only Pillow (`pip install pillow`). Run the scripts with `python3`, outside `public/`.

## Size tuning (the usual follow-up)

- `spriteHeight` = on-screen height of the **whole cell**, not the body. build_sheet prints the cell
  size and how much of it the idle pose fills. If the cell gets taller, raise `spriteHeight` by the same ratio.
- `heightCm` instead of `spriteHeight` lets the loader measure the idle figure and size it from the real
  height (`sizeFromHeight` in `config.ts`). `build` (`slim`/`normal`/`big`) sets the collision width.
- **The rules come first; the art is a reference.** The game never reads who hits whom from the drawings
  (AI sheets aren't consistent): body size comes from `heightCm` (`BODY_RATIO` of the person's height); where it
  can be hit is `BODY_PARTS` of that box (legs, torso, narrower head); attack boxes come from the shared table in
  `DEFAULT_FIGHTER.attacks` (`config.ts`: reach ladder light < medium < heavy, `y`/`h` written for an 80 px body
  and scaled by `fitAttacksToBody`), unless a fighter.json overrides a move on purpose. Only the hit sparks use
  the drawing at run time (the loaded fighter's `tips`).
- `npm run measure-hitboxes` prints each move's box next to how far its drawing reaches, and flags a move drawn
  25%+ longer or shorter than its box. Use it to decide what to redraw, and as the reference when changing the
  table (then `npm run balance`, the `balance` skill). Known: Tio Gui's `chk` (sweep) is drawn kicking backwards,
  and his sheet still lacks some final frames.
- In TREINO, pause → HITBOX: SIM shows the boxes (cyan: body, purple: the attack's arm or leg, which can be hit;
  red: what hits this frame, projectiles included). A frame drawn far outside its box: redraw the frame.
- `feet` = image pixels between the soles and the cell bottom. 10 at `--height 400` sinks the soles about 3 game px
  into the floor so the fighter stands in their shadow.
- `breath` (in `sheet`, default 0.74) = where the idle breathing cuts the frame, as a fraction of its height from the
  top; above it rises 1 game px. Put it across something plain (trousers, coat). A line through a belt or sash shows.
- Fighter looks blurry or shimmery: pixel art only stays crisp at integer scale (`render.ts`). Leave it.

## Crooked single-image sheets

`python3 tools/repack_sheet.py IN.png ../allemande-fighter-media/masters/<id>/sheet.png --cols 4 --rows 5 --jump 7 [--each]`
finds each blob, re-grids it, and puts the feet at the cell base (then export with `to_webp.py`). `--each` puts every frame on the base,
including air frames (the game raises the fighter), which is right for full sheets.

## Rules that save regenerations

- Facing RIGHT, transparent background, full body, same scale everywhere. The game mirrors the sprite.
- **Body only.** Every effect is drawn by the game (see below), never in the sprite.
- No capes, ribbons or instruments sticking out: they break the blob separation and the hitboxes.
- Missing poses fall back automatically (`poseFallbacks` in `src/core/animation.ts`): a crouch attack uses the
  squashed standing one, an air attack uses the standing one, knockdown uses ko, rising uses chp, rush uses hk
  (mirrored to fake a spin).

## Effects: all drawn in code

Hand-made art is only the characters (sheet, art), icons, backgrounds and the MAX cut-ins (art.webp).
Every effect is code: shots, impacts, uppercut, rush ring, hits, guards, specials powering up
(`src/engine/vfx.ts`), floor dust and KO smoke (`vfx.drawDust`), sparks and flares (`src/engine/fx.ts`).
A teacher's `"vfx"` in fighter.json picks the specials' style: `"glow"` (default, soft light),
`"plasma"` (Tio Gui: crackling electric arcs, plasma globes) or `"sound"` (Chamy: audio-waveform
bars bouncing like a live meter, in lines, rings and around the belt, plus musical notes). A new style is a branch in each vfx.ts special.

## Portraits

`art.webp` + `"hudFace": {"x", "y", "size"}` (a face square in art.webp pixels) gives the select and HUD portraits.
Find the square by opening art.webp (or its master) in an image viewer, not by reading the file.
