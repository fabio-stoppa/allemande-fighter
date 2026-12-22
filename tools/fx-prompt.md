# Prompts: energy effects

Prompts for the energy effects the game still draws in code. Two kinds:

- **Per teacher** (`rising-fx.png`, `rush-fx.png` in the teacher's folder): single images, colored like that
  teacher's special. The game already loads them; drop the file in and it's used.
- **Shared strips** (one image for every teacher): 6-frame animations like the impact sheet.
  They're drawn in **white and gray**, and the game tints them with each special's color, so a new teacher
  needs no new strip.

All eight were made in one sheet ("Sprites de Efeitos Elementais em Pixel Art.png"): the four teacher
images along the top, then one row per strip. `tools/cut_impacts.py` cuts it into `src/assets/impacts.png`
and the teachers' folders; a new sheet needs its boxes measured again in that script.

Always attach `Sprite Sheet de Impactos Arcade Retro.png` as the style reference: same pixel size, same
dark outline, same chunky shapes. For the per-teacher images, also attach the teacher's `art.png` and
`projectile-anim.png` (or `projectile.png`), so the effect matches the shot.

If the tool can't do transparency, ask for a **flat pure black background** instead: the cutting script
can key it out. No soft glow or haze around the shapes either way: the game adds its own glow.

---

## 1. Chamy

Theme: a minstrel/bard; the shot is "Onda Sonora", yellow sound waves with a ♪.

### `public/fighters/chamy/rising-fx.png`: "Salto do Menestrel" (#ffb347)

Drawn from the floor up to the fist as the uppercut rises, mirrored when Chamy faces left.

```
A single visual-effect sprite in 16-bit pixel-art fighting-game style, matching the attached impact sheet (same pixel size, dark outline, chunky shapes), for a rising uppercut called "Salto do Menestrel" by a bard character: a narrow vertical column of swirling warm-orange (#ffb347) sound waves, ribbons of music and small music notes (♪), spiraling upward. Faint, thin and broken at the bottom; bright, widest and bursting at the top, with a white-hot core and a few notes flying off the top. Width to height about 1 : 4. Symmetric left to right. No character, no hand, no text. Transparent background, nothing else in the image.
```

### `public/fighters/chamy/rush-fx.png`: "Ciranda do Bardo" (#f4d58d)

Drawn around Chamy's waist, twice the kick reach wide; the game mirrors it every 4 frames to fake the spin.

```
A single visual-effect sprite in 16-bit pixel-art fighting-game style, matching the attached impact sheet (same pixel size, dark outline, chunky shapes), for a spinning kick called "Ciranda do Bardo" by a bard character: a flat horizontal whirlwind ring seen slightly from above, made of pale-gold (#f4d58d) wind streaks and curved sound-wave arcs, with a few small music notes (♪) caught in the swirl. Brighter and thicker on the near (bottom) side, thinner and fainter on the far (top) side. Width to height about 3 : 1, with an EMPTY middle where the character's body goes. No character, no text. Transparent background, nothing else in the image.
```

## 2. Tio Gui

Theme: an electric guitar; the shot is "Acorde Trovão", a green thunder chord with a ♫.

### `public/fighters/tio-gui/rising-fx.png`: "Solo nas Alturas" (#7dffb0)

```
A single visual-effect sprite in 16-bit pixel-art fighting-game style, matching the attached impact sheet (same pixel size, dark outline, chunky shapes), for a rising uppercut called "Solo nas Alturas" by an electric-guitar character: a narrow vertical column of mint-green (#7dffb0) electricity, a crackling lightning pillar with zig-zag bolts twisting around it and a couple of small music notes (♫). Faint, thin and broken at the bottom; bright, widest and exploding at the top, with a white-hot core and sparks shooting off the top. Width to height about 1 : 4. Symmetric left to right. No character, no hand, no guitar, no text. Transparent background, nothing else in the image.
```

### `public/fighters/tio-gui/rush-fx.png`: "Distorção Giratória" (#34d399)

```
A single visual-effect sprite in 16-bit pixel-art fighting-game style, matching the attached impact sheet (same pixel size, dark outline, chunky shapes), for a spinning kick called "Distorção Giratória" by an electric-guitar character: a flat horizontal ring of emerald-green (#34d399) distorted energy seen slightly from above, made of jagged, zig-zag sound-wave lines like a distorted guitar signal, with small electric sparks. Brighter and thicker on the near (bottom) side, thinner and fainter on the far (top) side. Width to height about 3 : 1, with an EMPTY middle where the character's body goes. No character, no text. Transparent background, nothing else in the image.
```

---

## 3. Shared strips (`src/assets/impacts.png`)

All in white and grays, 6 frames in one row, evenly spaced, the same center point in every frame.

### Charge burst (special startup, at the chest; smaller one at the hand on release)

```
A sprite sheet in 16-bit pixel-art fighting-game style, matching the attached impact sheet (same pixel size, dark outline, chunky shapes): one horizontal row of 6 animation frames of an ENERGY CHARGE BURST, evenly spaced, all centered on the same point. Drawn ONLY in white, light gray and mid gray with a dark gray outline (no other colors: the game tints it). Frame 1: a small bright point with thin lines being sucked inward. Frame 2: lines and small particles converging into a growing glowing ball. Frame 3: a round ball of energy with a white-hot core, crackling. Frame 4: it bursts outward into a ring with short radiating rays. Frame 5: the ring wide and thin, breaking apart. Frame 6: a few fading fragments. No character, no text. Transparent background, nothing else in the image.
```

### MAX burst (MAX activation, with the screen freeze)

```
A sprite sheet in 16-bit pixel-art fighting-game style, matching the attached impact sheet (same pixel size, dark outline, chunky shapes): one horizontal row of 6 animation frames of a HUGE SUPER-MOVE POWER EXPLOSION, evenly spaced, all centered on the same point, bigger and more dramatic than a normal hit. Drawn ONLY in white, light gray and mid gray with a dark gray outline (no other colors: the game tints it). Frame 1: a blinding star with long thin rays. Frame 2: a large round blast with a white core and jagged edges. Frame 3: the blast at full size with two shockwave rings around it and long spikes. Frame 4: the rings expanding, the core breaking into shards. Frame 5: wide broken rings and flying shards. Frame 6: scattered fading fragments. No character, no text. Transparent background, nothing else in the image.
```

### MAX shot arcs (crackling around the MAX projectile while it flies)

```
A sprite sheet in 16-bit pixel-art fighting-game style, matching the attached impact sheet (same pixel size, dark outline, chunky shapes): one horizontal row of 6 animation frames of ELECTRIC ARCS crackling around an empty round center, evenly spaced, all centered on the same point. Drawn ONLY in white and light gray with a dark gray outline (no other colors: the game tints it). Each frame: 3 or 4 short zig-zag lightning arcs hugging an invisible circle, at different positions in every frame so it flickers when played as a loop. Keep the center EMPTY (the projectile sits there). No character, no text. Transparent background, nothing else in the image.
```

### KO smoke (rises from the beaten fighter)

Not energy, so it gets real colors and the game lights it like the floor dust.

```
A sprite sheet in 16-bit pixel-art fighting-game style, matching the attached impact sheet (same pixel size, dark outline, chunky shapes, same palette as its dust cloud row): one horizontal row of 6 animation frames of a PUFF OF SMOKE after a knockout blow, evenly spaced, all sharing the same bottom-center point. Warm gray and brown-gray smoke with darker shading, a few small dark debris bits. Frame 1: a small dense puff. Frames 2-3: billowing up and outward into a rounded cloud. Frames 4-5: the cloud rising, thinning and breaking into separate puffs. Frame 6: a few small fading wisps. No fire, no glow, no character, no text. Transparent background, nothing else in the image.
```
