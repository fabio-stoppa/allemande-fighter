# Prompts: a new fighter from scratch

Four images per fighter, in this order (each one is the reference for the next):

1. `art.png`: full-body character art (character select screen, and the reference for everything else)
2. `sheet.png`: the 64-frame sprite sheet (all moves, **body only, no effects**), generated in 16 strips
3. `projectile.png`: the projectile of the first special
4. `rising-fx.png` and `rush-fx.png` (optional): the effects of the other two specials (filled-in examples
   and the shared energy strips: `tools/fx-prompt.md`). Without
   them, the game draws its own effects in each special's color.

Fill in the `[brackets]` before sending.

---

## 1. Character art (`art.png`)

Attach 1–3 photos of the person.

```
Create full-body character art of the person in the attached photos as a fighter in a retro 16-bit arcade fighting game (Street Fighter II / Darkstalkers era): detailed hand-painted pixel art, bold dark outlines, strong rim light, rich but limited palette.

Character: [NAME], a music teacher who plays [INSTRUMENT]. Theme: [THEME, e.g. "medieval bard", "cyberpunk rocker"]. Keep the person's real face, hair, beard, glasses and build recognizable. Outfit: [OUTFIT, or "based on the theme"]. Accent color: [COLOR] (also used for their special moves).

Pose: standing in a confident fighting stance, full body from head to feet, facing RIGHT, three-quarter view. The [INSTRUMENT] is slung on the back or held close against the body. It must not stick out far from the silhouette.

Transparent background, no floor, no shadow, no text, no effects or glows. High resolution, the character filling the height of the image.
```

## 2. Sprite sheet (`sheet.png`), in 16 strips

Generating all 64 frames in one image leaves each figure tiny (about 250 px tall) and blurry
on a big screen. So the sheet is generated in **16 strips of 4 poses**. Every strip starts with
the idle pose as a size reference, which `tools/build_sheet.py` uses to make all strips the same
size before assembling the sheet.

For each strip: open a new message, attach `art.png` (and, from strip 2 on, the finished strip 1
as a style reference), and send the **base prompt** with the strip's 4 lines pasted at the end.
Pick the **widest aspect ratio (21:9 or 16:9) and the highest resolution** the generator offers.
Save the results as `strip01.png` … `strip16.png`.

**Base prompt**

```
Using the attached character art as the exact reference, draw the SAME character (identical face, hair, outfit, colors, proportions, outline and 16-bit pixel-art fighting-game style) in a single horizontal row of 5 full-body poses, evenly spaced from left to right.

- Pose 1 (far left) is ALWAYS the idle fighting stance from the reference: fists up, weight on the back leg. Then the 4 poses listed below, in that order.
- All 5 at the same scale, as large as possible: the idle pose fills almost the full height of the image.
- All facing RIGHT. Transparent background. No floor, shadows, text, labels, numbers or frames.
- Wide empty gaps between the figures: they must never touch or overlap, even extended arms and legs.
- BODY ONLY. No effects of any kind: no projectiles, energy, fire, glows, auras, sparks, sound waves, music notes, speed lines, motion blur or impact flashes.
- Nothing long or wide extending from the body: no whips, ribbons, cables, flaring capes or scarves, no weapons. The [INSTRUMENT] stays slung on the back or pressed against the body and is never swung or held out.

The 4 poses:
[PASTE THE 4 LINES OF THE STRIP HERE]
```

**The strips** (the number is the frame in the final sheet)

```
Strip 1
 1  Walk 1: stepping forward, front foot lifting.
 2  Walk 2: legs passing, mid-stride.
 3  Walk 3: front foot landing, back heel lifting.
 4  Walk 4: legs passing the other way.

Strip 2
 5  Hit: struck in the face, head snapped back, body bent backwards, wincing.
 6  Crouch 1: going down, knees half bent, guard up.
 7  Crouch 2: fully crouched, knees deeply bent, fists by the chin, about two thirds of standing height.
 8  Standing block: forearms raised in front of face and chest, bracing, leaning back.

Strip 3
 9  Crouching block: crouched, forearms raised in front of the face.
10  Crouching hit: crouched, head snapped back, guard broken.
11  Jump 1: leaving the ground, body stretched upward, arms up.
12  Jump 2: mid-air, knees tucked to the chest.

Strip 4
13  Jump 3: coming down, legs extending toward the ground.
14  Victory 1: fist pumped up, big grin.
15  Victory 2: triumphant pose with the [INSTRUMENT] (held close, playing a chord or raised overhead), mouth open shouting.
16  Knocked down 1: falling backwards, feet leaving the ground, body diagonal.

Strip 5
17  Knocked down 2: lying flat on the back on the floor, dazed.
18  Get up 1: sitting up, one hand pushing on the floor.
19  Get up 2: on one knee, rising.
20  Get up 3: almost standing, knees bent, guard coming up.

Strip 6
21  Throw 1: lunging forward with both arms reaching out to grab.
22  Throw 2: gripping an invisible opponent at chest height, pulling them in.
23  Throw 3: twisting the whole body, arms swung across, as if tossing someone over the shoulder.
24  Light punch, wind-up: fist pulled back slightly.

Strip 7
25  Light punch: fast straight jab at face height, arm extended.
26  Medium punch, wind-up: shoulder turned back.
27  Medium punch: strong straight punch, arm fully extended, body leaning in.
28  Heavy punch, wind-up 1: body coiled, fist pulled far back.

Strip 8
29  Heavy punch, wind-up 2: hips turning forward, fist starting forward.
30  Heavy punch: powerful hook or straight punch at full extension, whole body committed.
31  Light kick, wind-up: knee lifting.
32  Light kick: quick low front kick at knee height.

Strip 9
33  Medium kick, wind-up: knee chambered high.
34  Medium kick: side kick at waist height, leg fully extended.
35  Heavy kick, wind-up 1: pivoting on the standing foot, back turning.
36  Heavy kick, wind-up 2: leg swinging around, mid-spin.

Strip 10
37  Heavy kick: high roundhouse kick at head height, leg fully extended.
38  Special 1 (projectile), wind-up: both hands drawn back to one side, gathering power (NO energy drawn).
39  Special 1 (projectile), release: both palms (or the [INSTRUMENT]) thrust forward, firing (NO projectile drawn).
40  Crouching light punch, wind-up: crouched, fist at the hip.

Strip 11
41  Crouching light punch: crouched, quick jab forward at chest height.
42  Crouching medium punch, wind-up: crouched, shoulder back.
43  Crouching medium punch: crouched, strong punch forward, leaning in.
44  Crouching heavy punch, wind-up: very low, fist cocked down beside the knee.

Strip 12
45  Crouching heavy punch (anti-air uppercut): rising out of the crouch, fist driving straight up above the head.
46  Crouching light kick, wind-up: crouched, front foot lifting.
47  Crouching light kick: crouched, short poke kick at ankle height.
48  Crouching medium kick, wind-up: crouched, leg pulling back.

Strip 13
49  Crouching medium kick: crouched, leg fully extended forward just above the floor.
50  Sweep, wind-up: very low, one hand on the floor, body turning.
51  Sweep: one hand on the floor, leg fully extended flat along the floor at maximum reach.
52  Jumping light punch: mid-air, knees tucked, quick punch forward and down.

Strip 14
53  Jumping medium punch: mid-air, strong punch angled down.
54  Jumping heavy punch: mid-air, powerful downward hammer punch, body leaning forward.
55  Jumping light kick: mid-air, knee strike forward.
56  Jumping medium kick: mid-air, leg extended diagonally forward and down.

Strip 15
57  Jumping heavy kick: mid-air flying kick, body nearly horizontal, leg fully extended.
58  Special 2 (rising uppercut) 1: crouched low, fist cocked by the hip, about to spring up.
59  Special 2 (rising uppercut) 2: leaping straight up, one fist driving above the head, body stretched vertically, knees bent.
60  Special 2 (rising uppercut) 3: at the top of the leap, starting to fall, arm still up, legs dangling.

Strip 16 (only 3 poses: say "the 3 poses" and "a row of 4 poses" in the base prompt)
61  Special 3 (spinning rush) 1: crouched low, arms out, body twisting, about to spin.
62  Special 3 (spinning rush) 2: spinning with one leg kicking straight out FORWARD at waist height, arms tucked in.
63  Special 3 (spinning rush) 3: the same spin half a turn later, seen from the back, the kicking leg now pointing BACKWARD.
```

Frame 0 (idle) comes from strip 1's reference pose.

## 3. Projectile (`projectile.png`)

Better: an animated shot, as Chamy and Tio Gui have. Ask for a few sheets of 6 × 2 square cells (top row:
the ball forming and flying right; bottom row: its impact) and a few long MAX shot images, then run
`tools/cut_projectile.py` (see the sprites skill). The single image below is the simple fallback.

Attach `art.png`.

```
A single projectile sprite for the special move "[SPECIAL 1 NAME]" of the attached character, in the same 16-bit pixel-art fighting-game style: [DESCRIPTION, e.g. "a glowing ball of sound waves with a music note at its core"], in [COLOR] with a bright white core. It flies to the RIGHT: round head on the right, short trailing tail on the left. Compact, about as wide as it is tall (at most 1.5×). Transparent background, nothing else in the image, no text.
```

## 4. Effects (optional: `rising-fx.png`, `rush-fx.png`)

```
A single visual-effect sprite in 16-bit pixel-art fighting-game style for the rising uppercut "[SPECIAL 2 NAME]": a narrow vertical column of [DESCRIPTION, e.g. "flame mixed with sound waves"] in [COLOR], faint and thin at the bottom, bright and widest at the top where it bursts. About 1 : 4 width to height. No character, transparent background, no text.
```

```
A single visual-effect sprite in 16-bit pixel-art fighting-game style for the spinning rush "[SPECIAL 3 NAME]": a flat horizontal whirlwind ring seen slightly from above, made of [DESCRIPTION, e.g. "wind streaks and music notes"] in [COLOR], brighter on the near (bottom) side. About 3 : 1 width to height, with an empty middle where the character's body goes. No character, transparent background, no text.
```

---

## Into the game

Put the 16 strips in one folder and assemble the sheet (the strips go in name order):

```bash
python3 tools/build_sheet.py public/fighters/<id>/sheet.png ~/Downloads/<id>-strips/strip*.png
```

It prints how many figures it found in each strip (5, and 4 in the last one). If a strip shows
a different number, two figures were touching or one figure is split: regenerate that strip.
`--height` (default 400) is the idle pose's height in pixels in the sheet, enough to stay sharp
on a 1080p screen.

If Gemini mixed up the pose order or left out the idle pose in some strips, use `--pick`: a text
file that says, frame by frame, which figure goes there (`3.2` = strip 3, second figure, counting
the idle pose; `old:N` = frame N of the `--fill` sheet). A `scale 11 1.25` line enlarges one strip
that came out smaller. See `tools/picks/chamy.txt` and `tools/picks/tio-gui.txt`. `spriteHeight`
is relative to the cell height the script prints: if the cell gets taller, raise it in the same
proportion so the fighter keeps its size on screen.

In `fighter.json` (`feet` sinks the soles a little into the floor, about 3 game pixels, so the
fighter stands in their shadow instead of floating; 10 is right for the default `--height 400`):

```json
"sheet": {
  "cols": 8,
  "rows": 8,
  "fps": 8,
  "feet": 10,
  "frames": {
    "idle": 0, "walk": [1, 2, 3, 4], "hit": 5, "crouch": [6, 7],
    "block": 8, "crouchBlock": 9, "crouchHit": 10, "jump": [11, 12, 13], "win": [14, 15],
    "ko": [16, 17], "knockdown": [16, 17], "getup": [18, 19, 20], "throw": [21, 22, 23],
    "lp": [24, 25], "mp": [26, 27], "hp": [28, 29, 30],
    "lk": [31, 32], "mk": [33, 34], "hk": [35, 36, 37],
    "punch": [26, 27], "kick": [33, 34],
    "special": [38, 39],
    "clp": [40, 41], "cmp": [42, 43], "chp": [44, 45],
    "clk": [46, 47], "cmk": [48, 49], "chk": [50, 51],
    "jlp": 52, "jmp": 53, "jhp": 54, "jlk": 55, "jmk": 56, "jhk": 57,
    "rising": [58, 59, 60], "rush": [61, 62, 63]
  }
}
```

and name the three specials:

```json
"special": { "name": "[SPECIAL 1 NAME]", "color": "[COLOR]", "symbol": "♪" },
"rising": { "name": "[SPECIAL 2 NAME]", "color": "[COLOR]" },
"rush": { "name": "[SPECIAL 3 NAME]", "color": "[COLOR]" }
```

`npm test` checks the JSON and the frame numbers.
